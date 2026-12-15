import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import { db } from "@pi-dash/db";
import { encryptSecret, hasEncryptionKey } from "@pi-dash/db/encryption";
import {
  giftAttention,
  giftBasket,
  giftBasketWish,
  giftCampaign,
  giftItem,
  giftWish,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { env } from "@pi-dash/env/server";
import { enqueue, inTransaction } from "@pi-dash/jobs/enqueue";
import {
  GIFT_BASKET_MAX_WISHES,
  type GiftAttentionKind,
  GIFT_CHECKOUT_TIMEOUT_SECONDS,
  GIFT_HOLD_MINUTES,
  GIFT_MESSAGE_MAX_LENGTH,
  type GiftBasketStatus,
  giftSignOffKindValues,
  publicCampaignStatus,
  settleBasketWishes,
  WISH_PUBLIC_ID_LENGTH,
} from "@pi-dash/shared/gift-a-smile";
import { hasSpreadsheetFormulaPrefix } from "@pi-dash/shared/spreadsheet";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { createRequestLogger } from "evlog";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { uuidv7 } from "uuidv7";
import z from "zod";

import { PAN_PATTERN } from "@/lib/donor-schema";
import { basketPanContext } from "@/lib/gift-a-smile/basket-donor";
import { createRazorpayClient, type RazorpayClient } from "@/lib/razorpay/api";
import { razorpaySetup } from "@/lib/razorpay/config";
import {
  isCapturedPayment,
  type RazorpayPayment,
  razorpayPaymentSchema,
} from "@/lib/razorpay/payment";

/**
 * Server-only. A donor's checkout on the website: the Hold, the Razorpay
 * order, and what a payment does to each Wish. The rules are in
 * docs/architecture/gift-a-smile.md#checkout. Logs carry the Basket's order
 * reference, ids and counts; never a donor's details.
 */

const TAX_DETAILS_KEPT_MS = 24 * 60 * 60 * 1000;
const E2E_KEY_SECRET = "e2e-razorpay-key-secret";

interface GiftRazorpay {
  client: RazorpayClient;
  keyId: string;
  keySecret: string;
}

/**
 * The Razorpay account for checkout, or null when orders cannot be created:
 * no key secret, or a test key on a production server. Outside production
 * `RAZORPAY_E2E_API_URL` sends the calls to the E2E fake and stands in for
 * the key secret.
 */
export function giftRazorpay(): GiftRazorpay | null {
  const setup = razorpaySetup();
  if (!setup.enabled || setup.testInProduction) {
    return null;
  }
  const fakeUrl =
    env.NODE_ENV === "production" ? undefined : env.RAZORPAY_E2E_API_URL;
  if (fakeUrl) {
    const key = { id: env.RAZORPAY_KEY_ID ?? "", secret: E2E_KEY_SECRET };
    return {
      client: createRazorpayClient(key, { baseUrl: fakeUrl }),
      keyId: key.id,
      keySecret: key.secret,
    };
  }
  if (!setup.apiKey) {
    return null;
  }
  return {
    client: createRazorpayClient(setup.apiKey),
    keyId: setup.apiKey.id,
    keySecret: setup.apiKey.secret,
  };
}

const text = (max: number) => z.string().trim().min(1).max(max);
const noFormula = (value: string) => !hasSpreadsheetFormulaPrefix(value);
const FORMULA_MESSAGE = "Cannot begin with =, +, - or @";
const wishId = z.string().length(WISH_PUBLIC_ID_LENGTH);
const messageText = z.string().trim().max(GIFT_MESSAGE_MAX_LENGTH);

export const basketInputSchema = z.object({
  donor: z.object({
    email: z.email().max(254),
    name: text(160).refine(noFormula, FORMULA_MESSAGE),
    phone: z
      .string()
      .trim()
      .refine(
        (value) => parsePhoneNumberFromString(value, "IN")?.isValid() ?? false,
        "Enter a valid phone number"
      ),
  }),
  fundraiser: z
    .object({
      showAs: z.enum(["first_name", "friend"]),
      slug: text(80),
    })
    .nullish(),
  message: messageText.nullish(),
  messages: z.record(wishId, messageText).default({}),
  noticeVersion: z
    .string()
    .trim()
    .regex(/^[\w.-]{1,40}$/, "Unknown privacy notice version"),
  receipt: z
    .object({
      address: z.object({
        city: text(80).refine(noFormula, FORMULA_MESSAGE),
        line1: text(200).refine(noFormula, FORMULA_MESSAGE),
        line2: z
          .string()
          .trim()
          .max(200)
          .refine(noFormula, FORMULA_MESSAGE)
          .nullish(),
        pincode: z
          .string()
          .trim()
          .regex(/^\d{6}$/, "Enter a 6-digit pincode"),
        state: text(80).refine(noFormula, FORMULA_MESSAGE),
      }),
      pan: z
        .string()
        .trim()
        .toUpperCase()
        .regex(PAN_PATTERN, "Enter a valid PAN"),
    })
    .nullish(),
  signOff: z.object({
    kind: z.enum(giftSignOffKindValues),
    text: z.string().trim().max(60).nullish(),
  }),
  /** One per press of Pay, so a repeated request holds nothing twice. */
  clientKey: z.uuid().nullish(),
  turnstileToken: z.string().min(1).max(4096),
  /** The donor also wants the confirmation and the handover note on WhatsApp. */
  whatsappOptIn: z.boolean().optional(),
  wishes: z
    .array(wishId)
    .min(1)
    .max(GIFT_BASKET_MAX_WISHES)
    .refine((ids) => new Set(ids).size === ids.length, "Wishes repeat"),
});
export type BasketInput = z.infer<typeof basketInputSchema>;

/** `{ "donor.email": "Invalid email" }`, the shape the website shows by field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    fields[issue.path.join(".") || "body"] ??= issue.message;
  }
  return fields;
}

export type CreateBasketResult =
  | {
      amount: number;
      basketId: string;
      holdExpiresAt: string;
      keyId: string;
      kind: "created";
      orderId: string;
    }
  | { kind: "closed" }
  /** A known `clientKey` whose Basket is no longer open: paid, refunded or expired. */
  | { basketId: string; kind: "not_open"; status: BasketState["status"] }
  /** A known `clientKey` sent with other Wishes or another donor. */
  | { kind: "key_reused" }
  | { kind: "payment_unavailable" }
  | { kind: "unavailable"; unavailable: string[] };

/** Thrown inside the Hold transaction so that nothing stays held. */
class WishesUnavailable extends Error {
  readonly unavailable: string[];
  constructor(unavailable: string[]) {
    super("wishes_unavailable");
    this.unavailable = unavailable;
  }
}

/**
 * Puts a payment on the Needs attention list, once per kind. A repeat (the
 * webhook again, the daily comparison) changes nothing.
 */
export async function recordGiftAttention(input: {
  amountPaise: number;
  basketId: string | null;
  kind: GiftAttentionKind;
  paymentId: string;
}): Promise<void> {
  await db
    .insert(giftAttention)
    .values({ ...input, createdAt: new Date(), id: uuidv7() })
    .onConflictDoNothing();
}

const newOrderRef = () => `gas_${randomBytes(12).toString("hex")}`;

/**
 * Wishes a Basket may take: Available ones, and ones whose Hold has lapsed
 * without a payment, so a donor never waits on the expiry job.
 */
const takeable = (now: Date) =>
  or(
    eq(giftWish.state, "available"),
    and(
      eq(giftWish.state, "held"),
      inArray(
        giftWish.basketId,
        db
          .select({ id: giftBasket.id })
          .from(giftBasket)
          .where(
            and(
              eq(giftBasket.status, "open"),
              isNull(giftBasket.paymentId),
              lt(giftBasket.holdExpiresAt, now)
            )
          )
      )
    )
  );

/**
 * The Item's price now. A Held Wish keeps the price its donor saw, so a
 * price change passes it by; when it goes back on the list it takes the
 * Item's price again.
 */
export const currentItemPrice = sql<number>`coalesce((select ${giftItem.pricePaise} from ${giftItem} where ${giftItem.campaignId} = ${giftWish.campaignId} and lower(${giftItem.name}) = lower(${giftWish.item}) limit 1), ${giftWish.pricePaise})`;

/** Frees the Wishes a Basket still holds and ends the Basket, unless it was paid. */
async function releaseHolds(basketId: string, now: Date): Promise<boolean> {
  return await db.transaction(async (tx) => {
    const [basket] = await tx
      .select({
        campaignId: giftBasket.campaignId,
        paymentId: giftBasket.paymentId,
        status: giftBasket.status,
      })
      .from(giftBasket)
      .where(eq(giftBasket.id, basketId))
      .for("update");
    if (!basket || basket.status !== "open" || basket.paymentId) {
      return false;
    }
    // Once the wishlist is closed nobody can pick the Wish again, so it is
    // Covered like every other Wish left at close.
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, basket.campaignId));
    const open = campaign?.status === "draft" || campaign?.status === "open";
    await tx
      .update(giftWish)
      .set({
        basketId: null,
        pricePaise: currentItemPrice,
        state: open ? "available" : "covered",
        updatedAt: now,
      })
      .where(and(eq(giftWish.basketId, basketId), eq(giftWish.state, "held")));
    await tx
      .update(giftBasket)
      .set({ status: "expired", updatedAt: now })
      .where(eq(giftBasket.id, basketId));
    return true;
  });
}

/**
 * What a request with a known `clientKey` is answered: the Basket the first
 * request made, while its Hold lasts and the request asks for the same
 * Wishes for the same donor; otherwise why not. Null when the key is new.
 */
export async function basketForClientKey(
  input: Pick<BasketInput, "donor" | "wishes"> & { clientKey: string },
  now: Date = new Date()
): Promise<CreateBasketResult | null> {
  const [basket] = await db
    .select({
      amountPaise: giftBasket.amountPaise,
      donorEmail: giftBasket.donorEmail,
      holdExpiresAt: giftBasket.holdExpiresAt,
      id: giftBasket.id,
      razorpayOrderId: giftBasket.razorpayOrderId,
    })
    .from(giftBasket)
    .where(eq(giftBasket.clientKey, input.clientKey));
  if (!basket) {
    return null;
  }
  const lines = await db
    .select({ publicId: giftWish.publicId })
    .from(giftBasketWish)
    .innerJoin(giftWish, eq(giftWish.id, giftBasketWish.wishId))
    .where(eq(giftBasketWish.basketId, basket.id));
  const asked = new Set(input.wishes);
  if (
    basket.donorEmail !== input.donor.email.toLowerCase() ||
    lines.length !== asked.size ||
    lines.some((line) => !asked.has(line.publicId))
  ) {
    return { kind: "key_reused" };
  }
  const state = await basketState(basket.id, now);
  if (state && state.status !== "open") {
    return { basketId: basket.id, kind: "not_open", status: state.status };
  }
  const razorpay = giftRazorpay();
  // No order: the first request is still running, or its order failed.
  if (!(razorpay && basket.razorpayOrderId)) {
    return { kind: "payment_unavailable" };
  }
  return {
    amount: basket.amountPaise,
    basketId: basket.id,
    holdExpiresAt: basket.holdExpiresAt.toISOString(),
    keyId: razorpay.keyId,
    kind: "created",
    orderId: basket.razorpayOrderId,
  };
}

const UNIQUE_VIOLATION = "23505";
const isUniqueViolation = (error: unknown) =>
  [error, (error as { cause?: unknown } | null)?.cause].some(
    (e) =>
      (e as { code?: unknown } | null | undefined)?.code === UNIQUE_VIOLATION
  );

export async function createBasket(
  input: BasketInput,
  now: Date = new Date()
): Promise<CreateBasketResult> {
  const razorpay = giftRazorpay();
  // A PAN is stored encrypted or not at all.
  if (!razorpay || (input.receipt && !hasEncryptionKey())) {
    return { kind: "payment_unavailable" };
  }
  const [campaign] = await db
    .select()
    .from(giftCampaign)
    .orderBy(desc(giftCampaign.createdAt))
    .limit(1);
  if (
    !campaign ||
    publicCampaignStatus(
      {
        closesAt: campaign.closesAt.getTime(),
        opensAt: campaign.opensAt.getTime(),
        status: campaign.status,
      },
      now.getTime()
    ) !== "open"
  ) {
    return { kind: "closed" };
  }
  const basketId = randomUUID();
  const orderRef = newOrderRef();
  const holdExpiresAt = new Date(now.getTime() + GIFT_HOLD_MINUTES * 60_000);
  let amountPaise = 0;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(giftBasket).values({
        addressLine1: input.receipt?.address.line1 ?? null,
        addressLine2: input.receipt?.address.line2 || null,
        amountPaise: 0,
        campaignId: campaign.id,
        city: input.receipt?.address.city ?? null,
        clientKey: input.clientKey ?? null,
        createdAt: now,
        donorEmail: input.donor.email.toLowerCase(),
        donorName: input.donor.name,
        donorPhone:
          parsePhoneNumberFromString(input.donor.phone, "IN")?.number ??
          input.donor.phone,
        fundraiserShowAs: input.fundraiser?.showAs ?? null,
        fundraiserSlug: input.fundraiser?.slug ?? null,
        holdExpiresAt,
        id: basketId,
        message: input.message || null,
        noticeAcceptedAt: now,
        noticeVersion: input.noticeVersion,
        orderRef,
        whatsappOptIn: input.whatsappOptIn === true,
        pan: input.receipt
          ? encryptSecret(input.receipt.pan, basketPanContext(basketId))
          : null,
        pincode: input.receipt?.address.pincode ?? null,
        signOffKind: input.signOff.kind,
        signOffText: input.signOff.text || null,
        state: input.receipt?.address.state ?? null,
        updatedAt: now,
        wants80g: Boolean(input.receipt),
      });
      // One statement: each Wish moves only if it is still takeable.
      const held = await tx
        .update(giftWish)
        .set({ basketId, state: "held", updatedAt: now })
        .where(
          and(
            eq(giftWish.campaignId, campaign.id),
            inArray(giftWish.publicId, input.wishes),
            isNull(giftWish.withdrawnAt),
            takeable(now)
          )
        )
        .returning({
          id: giftWish.id,
          pricePaise: giftWish.pricePaise,
          publicId: giftWish.publicId,
        });
      if (held.length !== input.wishes.length) {
        const got = new Set(held.map((wish) => wish.publicId));
        throw new WishesUnavailable(input.wishes.filter((id) => !got.has(id)));
      }
      amountPaise = held.reduce((sum, wish) => sum + wish.pricePaise, 0);
      await tx.insert(giftBasketWish).values(
        held.map((wish) => {
          const words = input.messages[wish.publicId] || input.message || null;
          // A typed sign-off is the donor's words too: it waits for a
          // coordinator even when there is no Message.
          const review = Boolean(words) || input.signOff.kind === "custom";
          return {
            basketId,
            messageStatus: review ? ("pending" as const) : ("none" as const),
            messageText: words,
            pricePaise: wish.pricePaise,
            wishId: wish.id,
          };
        })
      );
      await tx
        .update(giftBasket)
        .set({ amountPaise })
        .where(eq(giftBasket.id, basketId));
    });
  } catch (error) {
    if (error instanceof WishesUnavailable) {
      return { kind: "unavailable", unavailable: error.unavailable };
    }
    // Two requests with one key raced: the other one made the Basket.
    if (input.clientKey && isUniqueViolation(error)) {
      const earlier = await basketForClientKey(
        { ...input, clientKey: input.clientKey },
        now
      );
      if (earlier) {
        return earlier;
      }
    }
    throw error;
  }
  try {
    // The Wishes stay in pi-dash: Razorpay learns our reference and no more.
    const order = await razorpay.client.createOrder({
      amountPaise,
      notes: { gift_basket: orderRef },
      receipt: orderRef,
    });
    await db
      .update(giftBasket)
      .set({ razorpayOrderId: order.id })
      .where(eq(giftBasket.id, basketId));
    return {
      amount: amountPaise,
      basketId,
      holdExpiresAt: holdExpiresAt.toISOString(),
      keyId: razorpay.keyId,
      kind: "created",
      orderId: order.id,
    };
  } catch (error) {
    await releaseHolds(basketId, now);
    const log = createRequestLogger({
      method: "POST",
      path: "/api/gift-a-smile/baskets",
    });
    log.set({ orderRef, step: "create_order" });
    log.error(error instanceof Error ? error : String(error));
    log.emit();
    return { kind: "payment_unavailable" };
  }
}

export const GIFT_CHECKOUT_TIMEOUT = GIFT_CHECKOUT_TIMEOUT_SECONDS;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isBasketId = (value: string) => UUID.test(value);

/** A payment attempt that may still succeed, or already has. */
const IN_FLIGHT = new Set(["authorized", "captured", "created"]);

/**
 * Checkout was dismissed, timed out or the page was hidden: free the Wishes
 * now, unless Razorpay knows of a payment attempt that has not failed. Then
 * the Holds stay and the webhook or the Hold's end decides. If Razorpay
 * cannot be asked, the Holds stay too.
 */
export async function releaseBasket(
  basketId: string,
  now: Date = new Date()
): Promise<boolean> {
  const [basket] = await db
    .select({
      paymentId: giftBasket.paymentId,
      razorpayOrderId: giftBasket.razorpayOrderId,
      status: giftBasket.status,
    })
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  if (!basket || basket.status !== "open" || basket.paymentId) {
    return false;
  }
  if (basket.razorpayOrderId) {
    const razorpay = giftRazorpay();
    if (!razorpay) {
      return false;
    }
    try {
      const attempts = await razorpay.client.listOrderPayments(
        basket.razorpayOrderId
      );
      if (
        attempts.unreadable > 0 ||
        attempts.items.some((payment) => IN_FLIGHT.has(payment.status))
      ) {
        return false;
      }
    } catch (error) {
      const log = createRequestLogger({
        method: "POST",
        path: "/api/gift-a-smile/baskets/:id/release",
      });
      log.set({ step: "order_payments" });
      log.error(error instanceof Error ? error : String(error));
      log.emit();
      return false;
    }
  }
  return await releaseHolds(basketId, now);
}

/** Ends every Basket whose Hold has lapsed without a payment. The `gift-a-smile-expire-holds` job. */
export async function expireGiftHolds(now: Date = new Date()): Promise<number> {
  const lapsed = await db
    .select({ id: giftBasket.id })
    .from(giftBasket)
    .where(
      and(
        eq(giftBasket.status, "open"),
        isNull(giftBasket.paymentId),
        lt(giftBasket.holdExpiresAt, now)
      )
    )
    .limit(500);
  let released = 0;
  for (const basket of lapsed) {
    if (await releaseHolds(basket.id, now)) {
      released += 1;
    }
  }
  // A donor can still pay a little after the Hold lapses, and is owed the
  // receipt asked for; a day later an unpaid Basket's tax details go.
  await db
    .update(giftBasket)
    .set({
      addressLine1: null,
      addressLine2: null,
      city: null,
      pan: null,
      pincode: null,
      state: null,
    })
    .where(
      and(
        eq(giftBasket.status, "expired"),
        isNull(giftBasket.paymentId),
        eq(giftBasket.wants80g, true),
        isNotNull(giftBasket.pan),
        lt(
          giftBasket.holdExpiresAt,
          new Date(now.getTime() - TAX_DETAILS_KEPT_MS)
        )
      )
    );
  return released;
}

export interface BasketResult {
  funded: string[];
  receipt: boolean;
  refunded: string[];
  status: "paid" | "partly_refunded" | "pending" | "refunded";
}

const PAID: readonly GiftBasketStatus[] = [
  "paid",
  "partly_refunded",
  "refunded",
];

export interface BasketState {
  funded: string[];
  receipt: boolean;
  refunded: string[];
  status: BasketResult["status"] | "expired" | "open";
}

/**
 * `GET baskets/:id`: where a Basket stands, for a page that reloaded or lost
 * its Checkout sheet. `open` while the Hold lasts, `expired` once it has
 * ended unpaid, otherwise what the payment did.
 */
export async function basketState(
  basketId: string,
  now: Date = new Date()
): Promise<BasketState | null> {
  const [basket] = await db
    .select({
      holdExpiresAt: giftBasket.holdExpiresAt,
      status: giftBasket.status,
    })
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  if (!basket) {
    return null;
  }
  if (PAID.includes(basket.status)) {
    return await basketResult(basketId);
  }
  const live = basket.status === "open" && basket.holdExpiresAt > now;
  return {
    funded: [],
    receipt: false,
    refunded: [],
    status: live ? "open" : "expired",
  };
}

/** What the website shows after Checkout; `pending` until a payment is recorded. */
export async function basketResult(
  basketId: string
): Promise<BasketResult | null> {
  const [basket] = await db
    .select({ status: giftBasket.status, wants80g: giftBasket.wants80g })
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  if (!basket) {
    return null;
  }
  if (!PAID.includes(basket.status)) {
    return { funded: [], receipt: false, refunded: [], status: "pending" };
  }
  const wishes = await db
    .select({ publicId: giftWish.publicId, result: giftBasketWish.result })
    .from(giftBasketWish)
    .innerJoin(giftWish, eq(giftWish.id, giftBasketWish.wishId))
    .where(eq(giftBasketWish.basketId, basketId))
    .orderBy(giftWish.publicId);
  const ids = (result: "funded" | "refunded") =>
    wishes
      .filter((wish) => wish.result === result)
      .map((wish) => wish.publicId);
  return {
    funded: ids("funded"),
    // A Basket refunded in full is no donation, so it has no receipt.
    receipt: basket.wants80g && basket.status !== "refunded",
    refunded: ids("refunded"),
    status: basket.status as BasketResult["status"],
  };
}

type PaymentFacts = Pick<
  RazorpayPayment,
  "amount" | "captured" | "id" | "order_id" | "status"
>;

export type SettleOutcome =
  | "already_settled"
  | "amount_mismatch"
  | "not_a_basket"
  | "not_paid"
  /** A second captured payment on an order that is already settled. */
  | "second_payment"
  | "settled";

/** The donor paid one order twice: the second payment funds nothing. */
function secondPayment(paymentId: string): "second_payment" {
  const log = createRequestLogger({ method: "SYSTEM", path: "gift/settle" });
  log.set({ paymentId });
  log.error("gift_second_payment");
  log.emit();
  return "second_payment";
}

/** Lists a second payment for a person to keep or refund. */
async function listSecondPayment(
  payment: PaymentFacts,
  basketId: string
): Promise<void> {
  await recordGiftAttention({
    amountPaise: payment.amount,
    basketId,
    kind: "second_payment",
    paymentId: payment.id,
  });
}

/**
 * Applies a payment to its Basket, once. Called by the webhook and by
 * confirm, in either order; the Basket's row lock and its payment id make
 * the second caller a no-op. A payment that is only authorised is captured
 * in full first, because nothing can be refunded before capture.
 */
export async function settleGiftPayment(
  payment: PaymentFacts,
  now: Date = new Date()
): Promise<SettleOutcome> {
  const orderId = typeof payment.order_id === "string" ? payment.order_id : "";
  if (!orderId) {
    return "not_a_basket";
  }
  const [known] = await db
    .select({ id: giftBasket.id, paymentId: giftBasket.paymentId })
    .from(giftBasket)
    .where(eq(giftBasket.razorpayOrderId, orderId));
  if (!known) {
    return "not_a_basket";
  }
  if (known.paymentId) {
    if (known.paymentId !== payment.id && isCapturedPayment(payment)) {
      await listSecondPayment(payment, known.id);
      return secondPayment(payment.id);
    }
    return "already_settled";
  }
  let paid = payment;
  if (!isCapturedPayment(payment)) {
    if (payment.status !== "authorized") {
      return "not_paid";
    }
    const razorpay = giftRazorpay();
    if (!razorpay) {
      return "not_paid";
    }
    // Orders capture automatically, so an `authorized` webhook often arrives
    // after Razorpay has captured; capturing again would be refused.
    const current = await razorpay.client.fetchPayment(payment.id);
    if (!current) {
      return "not_paid";
    }
    paid =
      current.status === "authorized"
        ? await razorpay.client.capturePayment(payment.id, payment.amount)
        : current;
    if (!isCapturedPayment(paid)) {
      return "not_paid";
    }
  }
  const outcome = await db.transaction(async (tx) => {
    const [basket] = await tx
      .select()
      .from(giftBasket)
      .where(eq(giftBasket.id, known.id))
      .for("update");
    if (!basket || basket.paymentId) {
      return basket?.paymentId && basket.paymentId !== paid.id
        ? secondPayment(paid.id)
        : "already_settled";
    }
    if (paid.amount !== basket.amountPaise) {
      const log = createRequestLogger({
        method: "SYSTEM",
        path: "gift/settle",
      });
      log.set({ orderRef: basket.orderRef, paymentId: paid.id });
      log.error("gift_payment_amount_mismatch");
      log.emit();
      return "amount_mismatch";
    }
    const lines = await tx
      .select({
        pricePaise: giftBasketWish.pricePaise,
        wishId: giftBasketWish.wishId,
      })
      .from(giftBasketWish)
      .where(eq(giftBasketWish.basketId, basket.id));
    const priceOf = new Map(
      lines.map((line) => [line.wishId, line.pricePaise])
    );
    // Locked in id order, so two Baskets sharing Wishes never deadlock.
    const locked = await tx
      .select({
        basketId: giftWish.basketId,
        state: giftWish.state,
        wishId: giftWish.id,
        withdrawnAt: giftWish.withdrawnAt,
      })
      .from(giftWish)
      .where(inArray(giftWish.id, [...priceOf.keys()]))
      .orderBy(giftWish.id)
      .for("update");
    const wishes = locked.map((wish) => ({
      ...wish,
      pricePaise: priceOf.get(wish.wishId) ?? 0,
    }));
    const wishOutcome = settleBasketWishes(
      basket.id,
      wishes.map((wish) => ({ ...wish, withdrawn: wish.withdrawnAt !== null }))
    );
    if (wishOutcome.funded.length > 0) {
      // At most ten Wishes; each keeps the price this donor paid.
      for (const id of wishOutcome.funded) {
        await tx
          .update(giftWish)
          .set({
            basketId: basket.id,
            paidPricePaise: priceOf.get(id) ?? null,
            state: "funded",
            updatedAt: now,
          })
          .where(eq(giftWish.id, id));
      }
      await tx
        .update(giftBasketWish)
        .set({ result: "funded" })
        .where(
          and(
            eq(giftBasketWish.basketId, basket.id),
            inArray(giftBasketWish.wishId, wishOutcome.funded)
          )
        );
    }
    if (wishOutcome.refunded.length > 0) {
      await tx
        .update(giftBasketWish)
        .set({ result: "refunded" })
        .where(
          and(
            eq(giftBasketWish.basketId, basket.id),
            inArray(giftBasketWish.wishId, wishOutcome.refunded)
          )
        );
    }
    await tx
      .update(giftBasket)
      .set({
        paidAt: now,
        paymentId: paid.id,
        refundPaise: wishOutcome.refundPaise,
        status: wishOutcome.status,
        updatedAt: now,
      })
      .where(eq(giftBasket.id, basket.id));
    // Queued with the commit, so a crash after it loses neither.
    if (wishOutcome.refundPaise > 0) {
      await enqueue(
        "gift-a-smile-refund",
        { basketId: basket.id },
        { db: inTransaction(tx), singletonKey: basket.id }
      );
    }
    await enqueue(
      "gift-a-smile-donor-message",
      { basketId: basket.id },
      { db: inTransaction(tx), singletonKey: basket.id }
    );
    return "settled";
  });
  if (outcome === "second_payment") {
    await listSecondPayment(paid, known.id);
  }
  if (outcome === "amount_mismatch") {
    await recordGiftAttention({
      amountPaise: paid.amount,
      basketId: known.id,
      kind: "amount_mismatch",
      paymentId: paid.id,
    });
  }
  return outcome;
}

export type ConfirmResult =
  | { kind: "invalid_signature" }
  | { kind: "not_found" }
  | { kind: "ok"; result: BasketResult };

const confirmInputSchema = z.object({
  razorpay_order_id: z.string().regex(/^order_\w{1,40}$/),
  razorpay_payment_id: z.string().regex(/^pay_\w{1,40}$/),
  razorpay_signature: z.string().regex(/^[0-9a-f]{64}$/i),
});

/** Checkout's success handler: HMAC-SHA256 of `order_id|payment_id` with the key secret. */
function validCheckoutSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): boolean {
  const expected = createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const actual = Buffer.from(signature, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function confirmBasket(
  basketId: string,
  body: unknown
): Promise<ConfirmResult> {
  const parsed = confirmInputSchema.safeParse(body);
  const razorpay = giftRazorpay();
  const [basket] = await db
    .select({
      orderId: giftBasket.razorpayOrderId,
      paymentId: giftBasket.paymentId,
    })
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  if (!basket) {
    return { kind: "not_found" };
  }
  if (
    !(
      parsed.success &&
      razorpay &&
      basket.orderId === parsed.data.razorpay_order_id &&
      validCheckoutSignature(
        parsed.data.razorpay_order_id,
        parsed.data.razorpay_payment_id,
        parsed.data.razorpay_signature,
        razorpay.keySecret
      )
    )
  ) {
    return { kind: "invalid_signature" };
  }
  if (!basket.paymentId) {
    // The webhook has not been here yet: read the payment and do its work.
    const payment = await razorpay.client.fetchPayment(
      parsed.data.razorpay_payment_id
    );
    if (payment && payment.order_id === basket.orderId) {
      await settleGiftPayment(payment);
    }
  }
  const result = await basketResult(basketId);
  return result ? { kind: "ok", result } : { kind: "not_found" };
}

/**
 * Sends back the price of the Wishes someone else took. The
 * `gift-a-smile-refund` job; a failure throws so pg-boss retries, and the
 * idempotency key keeps a retry from refunding twice.
 */
export async function refundTakenWishes(
  basketId: string
): Promise<"done" | "nothing" | "refunded"> {
  const [basket] = await db
    .select()
    .from(giftBasket)
    .where(eq(giftBasket.id, basketId));
  if (!(basket?.paymentId && basket.refundPaise > 0)) {
    return "nothing";
  }
  if (basket.refundId) {
    return "done";
  }
  const razorpay = giftRazorpay();
  if (!razorpay) {
    throw new Error("Razorpay is not configured for refunds");
  }
  const refund = await razorpay.client.refundPayment({
    amountPaise: basket.refundPaise,
    idempotencyKey: `${basket.orderRef}_taken`,
    paymentId: basket.paymentId,
    receipt: `${basket.orderRef}_taken`,
  });
  await db
    .update(giftBasket)
    .set({ refundId: refund.id, updatedAt: new Date() })
    .where(eq(giftBasket.id, basketId));
  return "refunded";
}

const WEBHOOK_PAYMENT_EVENTS = new Set([
  "order.paid",
  "payment.authorized",
  "payment.captured",
]);

/**
 * A verified Razorpay delivery, looked at for Gift a Smile before the
 * donation path sees it: a payment for a Basket's order is settled (and an
 * authorised one captured). Any other delivery is "not_a_basket".
 */
export async function settleGiftWebhook(body: unknown): Promise<SettleOutcome> {
  const delivery = body as {
    event?: unknown;
    payload?: { payment?: { entity?: unknown } };
  } | null;
  if (
    typeof delivery?.event !== "string" ||
    !WEBHOOK_PAYMENT_EVENTS.has(delivery.event)
  ) {
    return "not_a_basket";
  }
  const parsed = razorpayPaymentSchema.safeParse(
    delivery.payload?.payment?.entity
  );
  return parsed.success
    ? await settleOrListGiftPayment(parsed.data)
    : "not_a_basket";
}

/**
 * Settles a payment, or puts it on the Needs attention list when it is paid
 * and names a Basket this dashboard does not have. Used by the webhook and
 * by the daily comparison with Razorpay.
 */
export async function settleOrListGiftPayment(
  payment: RazorpayPayment
): Promise<SettleOutcome> {
  const outcome = await settleGiftPayment(payment);
  const notes = Array.isArray(payment.notes) ? null : payment.notes;
  if (
    outcome === "not_a_basket" &&
    notes?.gift_basket &&
    isCapturedPayment(payment)
  ) {
    await recordGiftAttention({
      amountPaise: payment.amount,
      basketId: null,
      kind: "unmatched_payment",
      paymentId: payment.id,
    });
  }
  return outcome;
}
