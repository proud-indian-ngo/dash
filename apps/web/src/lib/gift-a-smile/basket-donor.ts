import { db } from "@pi-dash/db";
import { decryptSecret } from "@pi-dash/db/encryption";
import {
  giftBasket,
  giftCampaign,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { GIFT_RAW_KEYS } from "@pi-dash/shared/gift-a-smile";
import { eq } from "drizzle-orm";

import {
  DEFAULT_NOTES_KEYS,
  type NotesField,
  type NotesKeys,
} from "@/lib/razorpay/notes-keys";

/** The AAD of a Basket's PAN: the value opens only on its own row. */
export const basketPanContext = (basketId: string) =>
  `gift_basket.pan:${basketId}`;

/**
 * Server-only. What a Basket adds to its payment's staged import row, so
 * the existing donation path records the donor the checkout collected: the
 * name, the address and, when the donor asked for an 80G receipt, the PAN,
 * under the notes keys the import reads; the Basket's email and phone; and
 * the Gift a Smile markers (`giftMarkers`). Empty for any other payment.
 */
export async function giftBasketRaw(
  orderId: unknown,
  keys: NotesKeys
): Promise<Record<string, string>> {
  if (typeof orderId !== "string" || orderId === "") {
    return {};
  }
  const [basket] = await db
    .select({
      addressLine1: giftBasket.addressLine1,
      addressLine2: giftBasket.addressLine2,
      city: giftBasket.city,
      email: giftBasket.donorEmail,
      id: giftBasket.id,
      name: giftBasket.donorName,
      noticeVersion: giftBasket.noticeVersion,
      orderRef: giftBasket.orderRef,
      pan: giftBasket.pan,
      phone: giftBasket.donorPhone,
      pincode: giftBasket.pincode,
      programmeId: giftCampaign.programmeId,
      state: giftBasket.state,
      wants80g: giftBasket.wants80g,
    })
    .from(giftBasket)
    .innerJoin(giftCampaign, eq(giftCampaign.id, giftBasket.campaignId))
    .where(eq(giftBasket.razorpayOrderId, orderId));
  if (!basket) {
    return {};
  }
  const raw: Record<string, string> = {
    [GIFT_RAW_KEYS.basket]: basket.orderRef,
    [GIFT_RAW_KEYS.noticeVersion]: basket.noticeVersion,
    [GIFT_RAW_KEYS.wants80g]: basket.wants80g ? "yes" : "no",
  };
  // Deleted 90 days after the handover; a payment is staged long before.
  if (basket.phone) {
    raw.contact = basket.phone;
  }
  if (basket.email) {
    raw.email = basket.email;
  }
  if (basket.programmeId) {
    raw[GIFT_RAW_KEYS.programmeId] = basket.programmeId;
  }
  const note = (field: NotesField, value: string | null) => {
    if (value) {
      const key = keys[field][0] ?? DEFAULT_NOTES_KEYS[field][0];
      raw[`notes.${key}`] = value;
    }
  };
  note("name", basket.name);
  note(
    "address",
    [basket.addressLine1, basket.addressLine2].filter(Boolean).join(", ")
  );
  note("city", basket.city);
  note("state", basket.state);
  note("pincode", basket.pincode);
  if (basket.wants80g) {
    note(
      "pan",
      basket.pan ? decryptSecret(basket.pan, basketPanContext(basket.id)) : null
    );
  }
  return raw;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The donation is recorded, so the donor's record now holds the PAN and
 * address: the Basket's copy goes. Called by the import in its transaction.
 */
export async function clearBasketTaxDetails(
  tx: Tx,
  orderRef: string
): Promise<void> {
  await tx
    .update(giftBasket)
    .set({
      addressLine1: null,
      addressLine2: null,
      city: null,
      pan: null,
      pincode: null,
      state: null,
    })
    .where(eq(giftBasket.orderRef, orderRef));
}
