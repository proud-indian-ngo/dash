import { db } from "@pi-dash/db";
import {
  giftAttention,
  giftBasket,
  giftBasketWish,
  giftCampaign,
  giftWish,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { enqueue, inTransaction } from "@pi-dash/jobs/enqueue";
import type { GiftAttentionKind } from "@pi-dash/shared/gift-a-smile";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { createRequestLogger } from "evlog";
import z from "zod";

import { HttpError } from "@/lib/http-error";

import {
  currentItemPrice,
  giftRazorpay,
  refundTakenWishes,
  settleOrListGiftPayment,
} from "./checkout";

/**
 * Server-only. The Needs attention list and the refunds a person starts.
 * Rules: docs/architecture/gift-a-smile.md#needs-attention-and-refunds.
 */

export interface GiftAttentionRow {
  amountPaise: number;
  createdAt: number;
  /** Whether the payment has a Basket, so Wishes can be assigned to it. */
  hasBasket: boolean;
  id: string;
  kind: GiftAttentionKind;
  paymentId: string;
}

/** Open items, oldest first: the longest wait is looked at first. */
export async function listAttention(): Promise<GiftAttentionRow[]> {
  const rows = await db
    .select()
    .from(giftAttention)
    .where(isNull(giftAttention.resolvedAt))
    .orderBy(giftAttention.createdAt);
  return rows.map((row) => ({
    amountPaise: row.amountPaise,
    createdAt: row.createdAt.getTime(),
    hasBasket: row.basketId !== null,
    id: row.id,
    kind: row.kind,
    paymentId: row.paymentId,
  }));
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The open item, locked, or a refusal. */
async function openItem(tx: Tx, id: string) {
  const [item] = await tx
    .select()
    .from(giftAttention)
    .where(eq(giftAttention.id, id))
    .for("update");
  if (!item) {
    throw new HttpError(404, "Not found");
  }
  if (item.resolvedAt) {
    throw new HttpError(409, "Someone has already settled this");
  }
  return item;
}

const resolved = (
  resolution: "assigned" | "kept" | "refunded",
  userId: string | null
) => ({ resolution, resolvedAt: new Date(), resolvedBy: userId });

/**
 * Keeps the money as a general donation. The donation itself is already
 * recorded by the Razorpay import, like any payment; this only ends the wait.
 */
export async function keepAsDonation(
  id: string,
  userId: string
): Promise<void> {
  await db.transaction(async (tx) => {
    const item = await openItem(tx, id);
    if (item.kind === "refund_failed") {
      throw new HttpError(409, "This donor is owed a refund");
    }
    await tx
      .update(giftAttention)
      .set(resolved("kept", userId))
      .where(eq(giftAttention.id, id));
  });
}

export const assignInputSchema = z.object({
  id: z.uuid(),
  wishIds: z.array(z.uuid()).min(1).max(50),
});

/**
 * Gives the payment's Basket free Wishes worth exactly what was paid, in
 * place of the ones it asked for. Needs a Basket: a payment without one has
 * no donor details to print on a Card or send a note to.
 */
export async function assignWishes(
  input: z.infer<typeof assignInputSchema>,
  userId: string
): Promise<void> {
  await db.transaction(async (tx) => {
    const item = await openItem(tx, input.id);
    if (item.kind === "refund_failed") {
      throw new HttpError(409, "This donor is owed a refund");
    }
    if (item.kind === "second_payment") {
      throw new HttpError(
        409,
        "This Basket is already paid. Keep the second payment as a donation or refund it."
      );
    }
    if (!item.basketId) {
      throw new HttpError(
        409,
        "This payment has no Basket. Keep it as a general donation or refund it."
      );
    }
    const [basket] = await tx
      .select()
      .from(giftBasket)
      .where(eq(giftBasket.id, item.basketId))
      .for("update");
    if (!basket || basket.paymentId) {
      throw new HttpError(409, "This Basket is already paid");
    }
    // A closed wishlist has no Available Wishes, and the Basket's own must
    // stay Covered for the buying list.
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, basket.campaignId));
    if (campaign?.status !== "draft" && campaign?.status !== "open") {
      throw new HttpError(
        409,
        "The wishlist is closed. Keep the payment as a general donation or refund it."
      );
    }
    const now = new Date();
    // The Wishes the Basket asked for go back first; it never paid for
    // them, and one of them may be picked again here.
    await tx
      .update(giftWish)
      .set({
        basketId: null,
        pricePaise: currentItemPrice,
        state: "available",
        updatedAt: now,
      })
      .where(and(eq(giftWish.basketId, basket.id), eq(giftWish.state, "held")));
    const wishes = await tx
      .select({ id: giftWish.id, pricePaise: giftWish.pricePaise })
      .from(giftWish)
      .where(
        and(
          eq(giftWish.campaignId, basket.campaignId),
          inArray(giftWish.id, input.wishIds),
          eq(giftWish.state, "available"),
          isNull(giftWish.withdrawnAt)
        )
      )
      .orderBy(giftWish.id)
      .for("update");
    if (wishes.length !== new Set(input.wishIds).size) {
      throw new HttpError(409, "One of these Wishes is no longer Available");
    }
    const total = wishes.reduce((sum, wish) => sum + wish.pricePaise, 0);
    if (total !== item.amountPaise) {
      throw new HttpError(
        409,
        "The Wishes must add up to exactly what was paid"
      );
    }
    await tx
      .delete(giftBasketWish)
      .where(eq(giftBasketWish.basketId, basket.id));
    await tx.insert(giftBasketWish).values(
      wishes.map((wish) => ({
        basketId: basket.id,
        // The donor's words wait for a coordinator: a Message, or a typed
        // sign-off alone.
        messageStatus:
          basket.message || basket.signOffKind === "custom"
            ? ("pending" as const)
            : ("none" as const),
        messageText: basket.message,
        pricePaise: wish.pricePaise,
        result: "funded" as const,
        wishId: wish.id,
      }))
    );
    for (const wish of wishes) {
      await tx
        .update(giftWish)
        .set({
          basketId: basket.id,
          paidPricePaise: wish.pricePaise,
          state: "funded",
          updatedAt: now,
        })
        .where(eq(giftWish.id, wish.id));
    }
    await tx
      .update(giftBasket)
      .set({
        amountPaise: total,
        paidAt: now,
        paymentId: item.paymentId,
        status: "paid",
        updatedAt: now,
      })
      .where(eq(giftBasket.id, basket.id));
    await tx
      .update(giftAttention)
      .set(resolved("assigned", userId))
      .where(eq(giftAttention.id, input.id));
    await enqueue(
      "gift-a-smile-donor-message",
      { basketId: basket.id },
      { db: inTransaction(tx), singletonKey: basket.id }
    );
  });
}

function razorpayOrRefuse() {
  const razorpay = giftRazorpay();
  if (!razorpay) {
    throw new HttpError(409, "Razorpay is not set up for refunds");
  }
  return razorpay;
}

/**
 * Finance settles an item with a refund: the whole payment when it never
 * became Wishes, or the automatic refund again when that had failed. The
 * idempotency key makes a second press the same refund.
 */
export async function refundAttention(
  id: string,
  userId: string
): Promise<void> {
  const [item] = await db
    .select()
    .from(giftAttention)
    .where(and(eq(giftAttention.id, id), isNull(giftAttention.resolvedAt)));
  if (!item) {
    throw new HttpError(409, "Someone has already settled this");
  }
  if (item.kind === "refund_failed") {
    if (!item.basketId) {
      throw new HttpError(409, "This refund has no Basket");
    }
    await refundTakenWishes(item.basketId);
  } else {
    await razorpayOrRefuse().client.refundPayment({
      amountPaise: item.amountPaise,
      idempotencyKey: `gas_att_${item.id.replaceAll("-", "")}`.slice(0, 40),
      paymentId: item.paymentId,
      receipt: `gas_att_${item.id.replaceAll("-", "")}`.slice(0, 40),
    });
  }
  await db.transaction(async (tx) => {
    const settled = await tx
      .update(giftAttention)
      .set(resolved("refunded", userId))
      .where(and(eq(giftAttention.id, id), isNull(giftAttention.resolvedAt)))
      .returning({ id: giftAttention.id });
    // The donor hears of a whole payment sent back, when the Basket tells
    // us who they are. A failed automatic refund was announced when paid.
    if (settled.length > 0 && item.basketId && item.kind !== "refund_failed") {
      await enqueue(
        "gift-a-smile-refund-note",
        { attentionId: item.id, basketId: item.basketId },
        { db: inTransaction(tx), singletonKey: `attention:${item.id}` }
      );
    }
  });
}

/** The automatic refund went through after all: its item needs nobody. */
export async function resolveRefundFailed(paymentId: string): Promise<void> {
  await db
    .update(giftAttention)
    .set(resolved("refunded", null))
    .where(
      and(
        eq(giftAttention.kind, "refund_failed"),
        eq(giftAttention.paymentId, paymentId),
        isNull(giftAttention.resolvedAt)
      )
    );
}

/**
 * Finance refunds one Wish of a paid Basket. Razorpay first, under a key
 * that makes a repeat the same refund; then the Wish leaves the donor: back
 * to Available while the wishlist is open and the gift is not bought,
 * otherwise Covered, so the child's gift never depends on the refund. The
 * receipt follows the refund through the existing `refund.processed` path.
 */
export async function refundWish(
  wishId: string
): Promise<{ basketId: string }> {
  const [line] = await db
    .select({
      basketId: giftBasket.id,
      orderRef: giftBasket.orderRef,
      paymentId: giftBasket.paymentId,
      pricePaise: giftBasketWish.pricePaise,
      publicId: giftWish.publicId,
    })
    .from(giftWish)
    .innerJoin(giftBasket, eq(giftBasket.id, giftWish.basketId))
    .innerJoin(
      giftBasketWish,
      and(
        eq(giftBasketWish.basketId, giftBasket.id),
        eq(giftBasketWish.wishId, giftWish.id)
      )
    )
    .where(and(eq(giftWish.id, wishId), eq(giftBasketWish.result, "funded")));
  if (!line?.paymentId) {
    throw new HttpError(409, "No donor's payment is on this Wish");
  }
  const key = `${line.orderRef}_w_${line.publicId}`;
  await razorpayOrRefuse().client.refundPayment({
    amountPaise: line.pricePaise,
    idempotencyKey: key,
    paymentId: line.paymentId,
    receipt: key,
  });
  await db.transaction(async (tx) => {
    const [basket] = await tx
      .select({ campaignId: giftBasket.campaignId })
      .from(giftBasket)
      .where(eq(giftBasket.id, line.basketId))
      .for("update");
    const marked = await tx
      .update(giftBasketWish)
      .set({ result: "refunded" })
      .where(
        and(
          eq(giftBasketWish.basketId, line.basketId),
          eq(giftBasketWish.wishId, wishId),
          eq(giftBasketWish.result, "funded")
        )
      )
      .returning({ wishId: giftBasketWish.wishId });
    // A second press found the refund already recorded.
    if (!basket || marked.length === 0) {
      return;
    }
    const now = new Date();
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, basket.campaignId));
    const [wish] = await tx
      .select({ state: giftWish.state })
      .from(giftWish)
      .where(eq(giftWish.id, wishId))
      .for("update");
    let state = wish?.state ?? "covered";
    if (state === "funded") {
      state = campaign?.status === "open" ? "available" : "covered";
    }
    await tx
      .update(giftWish)
      .set({
        basketId: null,
        paidPricePaise: null,
        // Back on the list, it takes its Item's price again.
        ...(state === "available" ? { pricePaise: currentItemPrice } : {}),
        state,
        updatedAt: now,
      })
      .where(eq(giftWish.id, wishId));
    const [kept] = await tx
      .select({ wishId: giftBasketWish.wishId })
      .from(giftBasketWish)
      .where(
        and(
          eq(giftBasketWish.basketId, line.basketId),
          eq(giftBasketWish.result, "funded")
        )
      )
      .limit(1);
    await tx
      .update(giftBasket)
      // `refundPaise` is the automatic refund alone and stays as settled:
      // adding this Wish to it would send it again with a failed
      // automatic refund's retry.
      .set({
        status: kept ? "partly_refunded" : "refunded",
        updatedAt: now,
      })
      .where(eq(giftBasket.id, line.basketId));
    await enqueue(
      "gift-a-smile-refund-note",
      { basketId: line.basketId, wishId },
      { db: inTransaction(tx), singletonKey: `${line.basketId}:${wishId}` }
    );
  });
  return { basketId: line.basketId };
}

const RECONCILE_DAYS = 3;

/**
 * The daily comparison: every payment Razorpay took in the last three days
 * for a Gift a Smile order is settled if a webhook was missed, and listed
 * when it fits no Basket. Settling is idempotent, so known payments pass.
 */
export async function reconcileGiftPayments(
  now: Date = new Date()
): Promise<{ listed: number; seen: number; settled: number }> {
  const razorpay = giftRazorpay();
  if (!razorpay) {
    return { listed: 0, seen: 0, settled: 0 };
  }
  const to = Math.floor(now.getTime() / 1000);
  const listing = await razorpay.client.listPayments({
    from: to - RECONCILE_DAYS * 24 * 60 * 60,
    to,
  });
  const orderIds = new Set(
    (
      await db
        .select({ orderId: giftBasket.razorpayOrderId })
        .from(giftBasket)
        .orderBy(desc(giftBasket.createdAt))
        .limit(5000)
    ).map((row) => row.orderId)
  );
  let seen = 0;
  let settled = 0;
  let listed = 0;
  for (const payment of listing.items) {
    const notes = Array.isArray(payment.notes) ? null : payment.notes;
    const ours =
      Boolean(notes?.gift_basket) ||
      (typeof payment.order_id === "string" && orderIds.has(payment.order_id));
    if (!ours) {
      continue;
    }
    seen += 1;
    try {
      const outcome = await settleOrListGiftPayment(payment);
      if (outcome === "settled") {
        settled += 1;
      } else if (outcome === "not_a_basket" || outcome === "amount_mismatch") {
        listed += 1;
      }
    } catch (error) {
      const log = createRequestLogger({
        method: "JOB",
        path: "gift-a-smile-reconcile",
      });
      log.set({ paymentId: payment.id });
      log.error(error instanceof Error ? error : String(error));
      log.emit();
    }
  }
  return { listed, seen, settled };
}
