import { db } from "@pi-dash/db";
import {
  giftAttention,
  giftBasket,
  giftBasketWish,
  giftCampaign,
  giftWish,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { renderGiftASmileEmail } from "@pi-dash/email";
import { sendEmail } from "@pi-dash/email/mailer";
import type { getBossInstance } from "@pi-dash/jobs/boss-instance";
import { withDefaultOutput } from "@pi-dash/jobs/handlers/create-handler";
import type {
  GiftBasketJobPayload,
  GiftFundraiserEmailPayload,
} from "@pi-dash/jobs/types";
import {
  buildGiftDonorMessage,
  giftNoticeCoversHandoverNote,
  giftNoticeCoversWhatsApp,
} from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";
import { getCloudTemplate, isCloudApiEnabled } from "@pi-dash/whatsapp/cloud";
import { sendWhatsAppNotification } from "@pi-dash/whatsapp/notify";
import { whatsappTemplate } from "@pi-dash/whatsapp/template-message";
import { and, eq } from "drizzle-orm";
import { createRequestLogger } from "evlog";

import { reconcileGiftPayments, resolveRefundFailed } from "./attention";
import {
  expireGiftHolds,
  recordGiftAttention,
  refundTakenWishes,
} from "./checkout";
import { handoverNoteDue, handoverNoteOptOutUrl } from "./fulfilment";
import {
  fundraiserForEmail,
  fundraiserManageUrl,
  fundraiserPublicUrl,
} from "./fundraisers";

type GiftRefundNotePayload = GiftBasketJobPayload &
  ({ attentionId: string } | { wishId: string });

const REGISTERED_KEY = "__gift_a_smile_worker_registered__";

interface DonorWhatsApp {
  noticeVersion: string;
  phone: string | null;
  whatsappOptIn: boolean;
}

/**
 * The WhatsApp copy of a donor message, for a donor who ticked WhatsApp on a
 * notice that covers it. It goes only through Meta's Cloud API with the
 * template approved; otherwise nothing is sent and the email stands alone.
 * GoWA is never used: a gateway number texting people who never wrote to it
 * risks a ban.
 */
async function sendDonorWhatsApp(
  basket: DonorWhatsApp,
  message: {
    idempotencyKey: string;
    template: ReturnType<typeof whatsappTemplate>;
    text: string;
  }
): Promise<string> {
  if (!(
    basket.whatsappOptIn && giftNoticeCoversWhatsApp(basket.noticeVersion)
  )) {
    return "not_opted_in";
  }
  if (!basket.phone) {
    return "contact_deleted";
  }
  if (!isCloudApiEnabled()) {
    return "cloud_api_off";
  }
  if ((await getCloudTemplate(message.template.name))?.status !== "APPROVED") {
    return "template_not_approved";
  }
  return await sendWhatsAppNotification(
    basket.phone,
    { template: message.template, text: message.text },
    { idempotencyKey: message.idempotencyKey }
  );
}

/**
 * What a donor gets once their payment is recorded: the confirmation email,
 * or the "wish taken" note when part or all of it was refunded, and the
 * confirmation on WhatsApp too for a donor who asked for it.
 */
async function sendDonorMessage(basketId: string): Promise<string> {
  const [basket] = await db
    .select({
      email: giftBasket.donorEmail,
      noticeVersion: giftBasket.noticeVersion,
      orderRef: giftBasket.orderRef,
      paymentId: giftBasket.paymentId,
      phone: giftBasket.donorPhone,
      wants80g: giftBasket.wants80g,
      whatsappOptIn: giftBasket.whatsappOptIn,
    })
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  if (!basket?.paymentId) {
    return "not_paid";
  }
  if (!basket.email) {
    return "contact_deleted";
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
  const funded = wishes.filter((wish) => wish.result === "funded");
  const message = buildGiftDonorMessage({
    funded,
    // Only a donor whose notice promised the note is offered the way out.
    handoverNoteOptOutUrl: giftNoticeCoversHandoverNote(basket.noticeVersion)
      ? handoverNoteOptOutUrl(basketId)
      : null,
    refunded: wishes.filter((wish) => wish.result === "refunded"),
    wants80g: basket.wants80g,
  });
  const result = await sendEmail({
    html: await renderGiftASmileEmail({
      heading: message.heading,
      lists: message.lists,
      note: message.note ?? undefined,
      paragraphs: message.paragraphs,
    }),
    idempotencyKey: `gift-a-smile-paid-${basket.orderRef}`,
    subject: message.subject,
    to: basket.email,
  });
  // A payment refunded in full is no confirmation; that stays an email.
  if (funded.length === 0) {
    return `email ${result.status}; whatsapp not_a_confirmation`;
  }
  const gifts = String(funded.length);
  const amount = formatPaise(
    funded.reduce((sum, wish) => sum + wish.pricePaise, 0)
  );
  const whatsapp = await sendDonorWhatsApp(basket, {
    idempotencyKey: `gift-a-smile-paid-whatsapp-${basket.orderRef}`,
    template: whatsappTemplate("gift_a_smile_payment", { amount, gifts }),
    text: `Thank you for your Gift a Smile payment to Proud Indian.\n\nGifts funded: ${gifts}\nAmount: ${amount}`,
  });
  return `email ${result.status}; whatsapp ${whatsapp}`;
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
      noticeVersion: giftBasket.noticeVersion,
      orderRef: giftBasket.orderRef,
      phone: giftBasket.donorPhone,
      photosUrl: giftCampaign.photosUrl,
      title: giftCampaign.title,
      whatsappOptIn: giftBasket.whatsappOptIn,
    })
    .from(giftBasket)
    .innerJoin(giftCampaign, eq(giftCampaign.id, giftBasket.campaignId))
    // Checked again here: the donor may have said no since it was queued.
    .where(and(eq(giftBasket.id, basketId), handoverNoteDue));
  if (!basket) {
    return "not_due";
  }
  // Deleted 90 days after the handover; the phone went with it.
  if (!basket.email) {
    return "contact_deleted";
  }
  if (!basket.photosUrl) {
    return "no_photos";
  }
  const result = await sendEmail({
    html: await renderGiftASmileEmail({
      cta: { label: "See the photos", url: basket.photosUrl },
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
  // The opt-out above covers this too: it is the same note.
  const whatsapp = await sendDonorWhatsApp(basket, {
    idempotencyKey: `gift-a-smile-delivered-whatsapp-${basket.orderRef}`,
    template: whatsappTemplate("gift_a_smile_handover", {
      campaign: basket.title,
    }),
    text: `The gifts of ${basket.title} have reached the children. Thank you for making one of them yours.`,
  });
  return `email ${result.status}; whatsapp ${whatsapp}`;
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

const REFUND_ARRIVES =
  "Refunds take 5 to 7 working days to reach the account you paid from.";

async function sendRefundEmail(input: {
  email: string | null;
  key: string;
  what: string;
}): Promise<string> {
  if (!input.email) {
    return "contact_deleted";
  }
  const result = await sendEmail({
    html: await renderGiftASmileEmail({
      heading: "Your Gift a Smile refund",
      paragraphs: [input.what, REFUND_ARRIVES],
    }),
    idempotencyKey: `gift-a-smile-refund-${input.key}`,
    subject: "Your Gift a Smile refund",
    to: input.email,
  });
  return result.status;
}

/** Tells a donor about one Wish finance refunded: the amount and when it arrives. */
async function sendWishRefundNote(basketId: string, wishId: string) {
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
  return await sendRefundEmail({
    email: line.email,
    key: `${line.orderRef}-${line.publicId}`,
    what: `We have refunded ${formatPaise(line.pricePaise)} for the ${line.item} for a child aged ${line.age} in ${line.neighbourhood}.`,
  });
}

/** Tells a donor that finance sent a whole payment back from Needs attention. */
async function sendPaymentRefundNote(basketId: string, attentionId: string) {
  const [item] = await db
    .select({
      amountPaise: giftAttention.amountPaise,
      email: giftBasket.donorEmail,
      orderRef: giftBasket.orderRef,
    })
    .from(giftAttention)
    .innerJoin(giftBasket, eq(giftBasket.id, giftAttention.basketId))
    .where(
      and(
        eq(giftAttention.id, attentionId),
        eq(giftAttention.basketId, basketId),
        eq(giftAttention.resolution, "refunded")
      )
    );
  if (!item) {
    return "not_refunded";
  }
  return await sendRefundEmail({
    email: item.email,
    key: `${item.orderRef}-${attentionId}`,
    what: `We have refunded your Gift a Smile payment of ${formatPaise(item.amountPaise)} in full.`,
  });
}

/** The three emails an organiser gets: the link, the approval and the final count. */
async function sendFundraiserEmail({
  fundraiserId,
  kind,
}: GiftFundraiserEmailPayload): Promise<string> {
  const fundraiser = await fundraiserForEmail(fundraiserId);
  if (!fundraiser) {
    return "gone";
  }
  if (!fundraiser.email) {
    return "contact_deleted";
  }
  const wishes = `${fundraiser.funded} ${fundraiser.funded === 1 ? "Wish" : "Wishes"}`;
  const content = {
    approved: {
      cta: {
        label: "Open your Fundraiser",
        url: fundraiserPublicUrl(fundraiser.slug),
      },
      heading: "Your Fundraiser is live",
      paragraphs: [
        `"${fundraiser.title}" is approved. Share its link with friends and family: every Wish they pay for through it counts on your page.`,
      ],
      subject: "Your Gift a Smile Fundraiser is live",
    },
    closed: {
      cta: {
        label: "See your Fundraiser",
        url: fundraiserPublicUrl(fundraiser.slug),
      },
      heading: "Your Fundraiser has ended",
      paragraphs: [
        `The wishlist is closed. "${fundraiser.title}" funded ${wishes}. Thank you for bringing people together for the children.`,
      ],
      subject: "Your Gift a Smile Fundraiser has ended",
    },
    link: {
      cta: {
        label: "Confirm and manage",
        url: fundraiserManageUrl(fundraiser.id),
      },
      heading: "Confirm your Fundraiser",
      paragraphs: [
        `You started "${fundraiser.title}". Open the link to confirm your email address; a coordinator then reads the title and story before the page goes public.`,
        "Keep this email: the same link is how you edit or close the page. Anyone with it can do the same, so do not forward it.",
      ],
      subject: "Confirm your Gift a Smile Fundraiser",
    },
  }[kind];
  const { subject, ...body } = content;
  const result = await sendEmail({
    html: await renderGiftASmileEmail(body),
    idempotencyKey: `gift-a-smile-fundraiser-${kind}-${fundraiser.id}`,
    subject,
    to: fundraiser.email,
  });
  return result.status;
}

/** One logged run of a Basket job; a failure throws so pg-boss retries it. */
function basketJob(
  path: string,
  run: (basketId: string) => Promise<string>
): (jobs: { data: GiftBasketJobPayload }[]) => Promise<{ outcomes: string[] }> {
  return async (jobs) => {
    // Kept in the job's output, so the send log shows what each one did.
    const outcomes: string[] = [];
    for (const job of jobs) {
      const log = createRequestLogger({ method: "JOB", path });
      log.set({ basketId: job.data.basketId });
      try {
        const outcome = await run(job.data.basketId);
        outcomes.push(outcome);
        log.set({ outcome });
      } catch (error) {
        log.error(error instanceof Error ? error : String(error));
        throw error;
      } finally {
        log.emit();
      }
    }
    return { outcomes };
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
  await boss.work<GiftRefundNotePayload>(
    "gift-a-smile-refund-note",
    withDefaultOutput<GiftRefundNotePayload>(async (jobs) => {
      for (const job of jobs) {
        const log = createRequestLogger({
          method: "JOB",
          path: "gift-a-smile-refund-note",
        });
        log.set({ basketId: job.data.basketId });
        try {
          log.set({
            outcome:
              "wishId" in job.data
                ? await sendWishRefundNote(job.data.basketId, job.data.wishId)
                : await sendPaymentRefundNote(
                    job.data.basketId,
                    job.data.attentionId
                  ),
          });
        } catch (error) {
          log.error(error instanceof Error ? error : String(error));
          throw error;
        } finally {
          log.emit();
        }
      }
    })
  );
  await boss.work<GiftFundraiserEmailPayload>(
    "gift-a-smile-fundraiser-email",
    withDefaultOutput<GiftFundraiserEmailPayload>(async (jobs) => {
      for (const job of jobs) {
        const log = createRequestLogger({
          method: "JOB",
          path: "gift-a-smile-fundraiser-email",
        });
        log.set({ fundraiserId: job.data.fundraiserId, kind: job.data.kind });
        try {
          log.set({ outcome: await sendFundraiserEmail(job.data) });
        } catch (error) {
          log.error(error instanceof Error ? error : String(error));
          throw error;
        } finally {
          log.emit();
        }
      }
    })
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
