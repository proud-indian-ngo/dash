import { db } from "@pi-dash/db";
import {
  giftBasket,
  giftBasketWish,
  giftCampaign,
  giftWish,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { renderNotificationEmail } from "@pi-dash/email";
import { sendEmail } from "@pi-dash/email/mailer";
import type { getBossInstance } from "@pi-dash/jobs/boss-instance";
import { withDefaultOutput } from "@pi-dash/jobs/handlers/create-handler";
import type { GiftBasketJobPayload } from "@pi-dash/jobs/types";
import {
  buildGiftDonorMessage,
  giftNoticeCoversHandoverNote,
} from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";
import { and, eq } from "drizzle-orm";
import { createRequestLogger } from "evlog";

import { reconcileGiftPayments, resolveRefundFailed } from "./attention";
import {
  expireGiftHolds,
  recordGiftAttention,
  refundTakenWishes,
} from "./checkout";
import { handoverNoteDue, handoverNoteOptOutUrl } from "./fulfilment";

const REGISTERED_KEY = "__gift_a_smile_worker_registered__";

/**
 * The email a donor gets once their payment is recorded: the confirmation,
 * or the "wish taken" note when part or all of it was refunded. Email only:
 * checkout requires an address, and receipts use WhatsApp only without one.
 */
async function sendDonorMessage(basketId: string): Promise<string> {
  const [basket] = await db
    .select({
      email: giftBasket.donorEmail,
      noticeVersion: giftBasket.noticeVersion,
      orderRef: giftBasket.orderRef,
      paymentId: giftBasket.paymentId,
      wants80g: giftBasket.wants80g,
    })
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  if (!basket?.paymentId) {
    return "not_paid";
  }
  const wishes = await db
    .select({
      age: giftWish.age,
      item: giftWish.item,
      neighbourhood: giftWish.neighbourhood,
      pricePaise: giftBasketWish.pricePaise,
      result: giftBasketWish.result,
    })
    .from(giftBasketWish)
    .innerJoin(giftWish, eq(giftWish.id, giftBasketWish.wishId))
    .where(eq(giftBasketWish.basketId, basketId))
    .orderBy(giftWish.publicId);
  const message = buildGiftDonorMessage({
    funded: wishes.filter((wish) => wish.result === "funded"),
    // Only a donor whose notice promised the note is offered the way out.
    handoverNoteOptOutUrl: giftNoticeCoversHandoverNote(basket.noticeVersion)
      ? handoverNoteOptOutUrl(basketId)
      : null,
    refunded: wishes.filter((wish) => wish.result === "refunded"),
    wants80g: basket.wants80g,
  });
  const result = await sendEmail({
    html: await renderNotificationEmail({
      heading: message.heading,
      lists: message.lists,
      paragraphs: message.paragraphs,
    }),
    idempotencyKey: `gift-a-smile-paid-${basket.orderRef}`,
    subject: message.subject,
    to: basket.email,
  });
  return result.status;
}

/**
 * The one note after the handover: thanks, and the album of approved group
 * photos. Sent on the notice the donor accepted at checkout, which says it
 * will come; never to a donor who said no or whose notice did not say so.
 */
async function sendDeliveryNote(basketId: string): Promise<string> {
  const [basket] = await db
    .select({
      email: giftBasket.donorEmail,
      orderRef: giftBasket.orderRef,
      photosUrl: giftCampaign.photosUrl,
      title: giftCampaign.title,
    })
    .from(giftBasket)
    .innerJoin(giftCampaign, eq(giftCampaign.id, giftBasket.campaignId))
    // Checked again here: the donor may have said no since it was queued.
    .where(and(eq(giftBasket.id, basketId), handoverNoteDue));
  if (!basket) {
    return "not_due";
  }
  if (!basket.photosUrl) {
    return "no_photos";
  }
  const result = await sendEmail({
    html: await renderNotificationEmail({
      ctaLabel: "See the photos",
      ctaUrl: basket.photosUrl,
      heading: "Your gift has been handed over",
      paragraphs: [
        `The gifts of ${basket.title} have reached the children. Thank you for making one of them yours.`,
        "The photos show the handover days as groups; to protect the children we do not share a photo of any one child.",
      ],
    }),
    idempotencyKey: `gift-a-smile-delivered-${basket.orderRef}`,
    subject: "Your Gift a Smile gift has been handed over",
    to: basket.email,
  });
  return result.status;
}

/**
 * The automatic refund for taken Wishes. A failure puts the payment on the
 * Needs attention list and still throws, so pg-boss retries; a later success
 * takes it off again.
 */
async function refundOrList(basketId: string): Promise<string> {
  const [basket] = await db
    .select({
      paymentId: giftBasket.paymentId,
      refundPaise: giftBasket.refundPaise,
    })
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  try {
    const outcome = await refundTakenWishes(basketId);
    if (basket?.paymentId) {
      await resolveRefundFailed(basket.paymentId);
    }
    return outcome;
  } catch (error) {
    if (basket?.paymentId) {
      await recordGiftAttention({
        amountPaise: basket.refundPaise,
        basketId,
        kind: "refund_failed",
        paymentId: basket.paymentId,
      });
    }
    throw error;
  }
}

/** Tells a donor about a refund finance made: the amount and when it arrives. */
async function sendRefundNote(basketId: string, wishId: string) {
  const [line] = await db
    .select({
      age: giftWish.age,
      email: giftBasket.donorEmail,
      item: giftWish.item,
      neighbourhood: giftWish.neighbourhood,
      orderRef: giftBasket.orderRef,
      pricePaise: giftBasketWish.pricePaise,
      publicId: giftWish.publicId,
    })
    .from(giftBasketWish)
    .innerJoin(giftBasket, eq(giftBasket.id, giftBasketWish.basketId))
    .innerJoin(giftWish, eq(giftWish.id, giftBasketWish.wishId))
    .where(
      and(
        eq(giftBasketWish.basketId, basketId),
        eq(giftBasketWish.wishId, wishId),
        eq(giftBasketWish.result, "refunded")
      )
    );
  if (!line) {
    return "not_refunded";
  }
  const result = await sendEmail({
    html: await renderNotificationEmail({
      heading: "Your Gift a Smile refund",
      paragraphs: [
        `We have refunded ${formatPaise(line.pricePaise)} for the ${line.item} for a child aged ${line.age} in ${line.neighbourhood}.`,
        "Refunds take 5 to 7 working days to reach the account you paid from.",
      ],
    }),
    idempotencyKey: `gift-a-smile-refund-${line.orderRef}-${line.publicId}`,
    subject: "Your Gift a Smile refund",
    to: line.email,
  });
  return result.status;
}

/** One logged run of a Basket job; a failure throws so pg-boss retries it. */
function basketJob(
  path: string,
  run: (basketId: string) => Promise<string>
): (jobs: { data: GiftBasketJobPayload }[]) => Promise<void> {
  return async (jobs) => {
    for (const job of jobs) {
      const log = createRequestLogger({ method: "JOB", path });
      log.set({ basketId: job.data.basketId });
      try {
        log.set({ outcome: await run(job.data.basketId) });
      } catch (error) {
        log.error(error instanceof Error ? error : String(error));
        throw error;
      } finally {
        log.emit();
      }
    }
  };
}

/**
 * Registers the Gift a Smile workers once per process. They live in the web
 * app because they use its Razorpay client. Called from
 * `server/plugins/jobs.ts`, which knip does not scan.
 * @public
 */
export async function registerGiftASmileWorker(
  boss: NonNullable<ReturnType<typeof getBossInstance>>
): Promise<void> {
  const flags = globalThis as Record<string, unknown>;
  if (flags[REGISTERED_KEY]) {
    return;
  }
  flags[REGISTERED_KEY] = true;
  await boss.work<Record<string, never>>(
    "gift-a-smile-expire-holds",
    { pollingIntervalSeconds: 10 },
    withDefaultOutput<Record<string, never>>(async () => {
      const released = await expireGiftHolds();
      if (released > 0) {
        const log = createRequestLogger({
          method: "JOB",
          path: "gift-a-smile-expire-holds",
        });
        log.set({ released });
        log.emit();
      }
    })
  );
  await boss.work<GiftBasketJobPayload>(
    "gift-a-smile-refund",
    withDefaultOutput<GiftBasketJobPayload>(
      basketJob("gift-a-smile-refund", refundOrList)
    )
  );
  await boss.work<GiftBasketJobPayload & { wishId: string }>(
    "gift-a-smile-refund-note",
    withDefaultOutput<GiftBasketJobPayload & { wishId: string }>(
      async (jobs) => {
        for (const job of jobs) {
          const log = createRequestLogger({
            method: "JOB",
            path: "gift-a-smile-refund-note",
          });
          log.set({ basketId: job.data.basketId });
          try {
            log.set({
              outcome: await sendRefundNote(job.data.basketId, job.data.wishId),
            });
          } catch (error) {
            log.error(error instanceof Error ? error : String(error));
            throw error;
          } finally {
            log.emit();
          }
        }
      }
    )
  );
  await boss.work<Record<string, never>>(
    "gift-a-smile-reconcile",
    withDefaultOutput<Record<string, never>>(async () => {
      const log = createRequestLogger({
        method: "JOB",
        path: "gift-a-smile-reconcile",
      });
      try {
        log.set(await reconcileGiftPayments());
      } catch (error) {
        log.error(error instanceof Error ? error : String(error));
        throw error;
      } finally {
        log.emit();
      }
    })
  );
  await boss.work<GiftBasketJobPayload>(
    "gift-a-smile-delivery-note",
    withDefaultOutput<GiftBasketJobPayload>(
      basketJob("gift-a-smile-delivery-note", sendDeliveryNote)
    )
  );
  await boss.work<GiftBasketJobPayload>(
    "gift-a-smile-donor-message",
    withDefaultOutput<GiftBasketJobPayload>(
      basketJob("gift-a-smile-donor-message", sendDonorMessage)
    )
  );
}
