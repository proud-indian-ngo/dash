import { createHmac, timingSafeEqual } from "node:crypto";

import { db } from "@pi-dash/db";
import {
  giftBasket,
  giftBasketWish,
  giftBlock,
  giftCampaign,
  giftWish,
  giftWishChild,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { env } from "@pi-dash/env/server";
import { enqueue, inTransaction } from "@pi-dash/jobs/enqueue";
import {
  flagGiftMessage,
  GIFT_NOTICE_BEFORE_HANDOVER_NOTE,
  type GiftMessageFlag,
  giftCardFor,
  giftSignOff,
  type WishState,
} from "@pi-dash/shared/gift-a-smile";
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import z from "zod";

import { HttpError } from "@/lib/http-error";

import { coverUnpaidBlocks } from "./blocks";
import { endFundraisers } from "./fundraisers";

/**
 * Server-only. What happens to a Wish after it is paid for: the donor's
 * Message is settled, the wishlist closes, the gift is bought, its Card is
 * printed and it is handed over. Rules: docs/architecture/gift-a-smile.md.
 */

const onList = isNull(giftWish.withdrawnAt);
/** States in which a donor's Basket, not general funds, paid for the Wish. */
const PAID_STATES: readonly WishState[] = ["funded", "bought", "handed_over"];
const paidByDonor = (wish: { basketId: string | null; state: WishState }) =>
  wish.basketId !== null && PAID_STATES.includes(wish.state);

async function campaignOf(campaignId: string) {
  const [campaign] = await db
    .select()
    .from(giftCampaign)
    .where(eq(giftCampaign.id, campaignId));
  if (!campaign) {
    throw new HttpError(404, "Campaign not found");
  }
  return campaign;
}

export interface GiftMessageRow {
  age: number;
  basketId: string;
  firstName: string;
  flags: GiftMessageFlag[];
  item: string;
  neighbourhood: string;
  signOff: string;
  text: string;
  wishId: string;
}

/** Messages waiting for a coordinator, flagged ones first. Only paid Baskets count. */
export async function listPendingMessages(
  campaignId: string
): Promise<GiftMessageRow[]> {
  const rows = await db
    .select({
      age: giftWish.age,
      basketId: giftBasketWish.basketId,
      donorName: giftBasket.donorName,
      firstName: giftWishChild.firstName,
      item: giftWish.item,
      neighbourhood: giftWish.neighbourhood,
      signOffKind: giftBasket.signOffKind,
      signOffText: giftBasket.signOffText,
      text: giftBasketWish.messageText,
      wishId: giftBasketWish.wishId,
    })
    .from(giftBasketWish)
    .innerJoin(giftBasket, eq(giftBasket.id, giftBasketWish.basketId))
    .innerJoin(giftWish, eq(giftWish.id, giftBasketWish.wishId))
    .innerJoin(giftWishChild, eq(giftWishChild.wishId, giftWish.id))
    .where(
      and(
        eq(giftBasket.campaignId, campaignId),
        eq(giftBasketWish.messageStatus, "pending"),
        eq(giftBasketWish.result, "funded")
      )
    )
    .orderBy(asc(giftBasket.paidAt), asc(giftWish.publicId));
  return rows
    .map((row) => ({
      age: row.age,
      basketId: row.basketId,
      firstName: row.firstName,
      flags: flagGiftMessage(
        `${row.text ?? ""} ${row.signOffKind === "custom" ? (row.signOffText ?? "") : ""}`
      ),
      item: row.item,
      neighbourhood: row.neighbourhood,
      signOff: giftSignOff(row.signOffKind, row.donorName, row.signOffText),
      text: row.text ?? "",
      wishId: row.wishId,
    }))
    .sort((a, b) => Number(b.flags.length > 0) - Number(a.flags.length > 0));
}

export const messageDecisionSchema = z
  .object({
    action: z.enum(["approve", "drop", "edit"]),
    basketId: z.uuid(),
    text: z.string().trim().min(1).max(200).optional(),
    wishId: z.uuid(),
  })
  .refine((value) => value.action !== "edit" || Boolean(value.text), {
    message: "Write the words the Card should carry",
    path: ["text"],
  });
export type MessageDecision = z.infer<typeof messageDecisionSchema>;

/**
 * Approve prints the donor's words, edit prints the coordinator's version,
 * drop prints the standard greeting. The donor is never told.
 */
export async function decideMessage(input: MessageDecision): Promise<void> {
  const key = and(
    eq(giftBasketWish.basketId, input.basketId),
    eq(giftBasketWish.wishId, input.wishId)
  );
  const [line] = await db
    .select({ text: giftBasketWish.messageText })
    .from(giftBasketWish)
    .where(and(key, eq(giftBasketWish.messageStatus, "pending")));
  if (!line) {
    throw new HttpError(409, "This Message was already settled");
  }
  const decided = {
    approve: { cardText: line.text, messageStatus: "approved" as const },
    drop: { cardText: null, messageStatus: "dropped" as const },
    edit: { cardText: input.text ?? null, messageStatus: "edited" as const },
  }[input.action];
  await db
    .update(giftBasketWish)
    .set(decided)
    .where(and(key, eq(giftBasketWish.messageStatus, "pending")));
}

/** Ends the season's giving: every Wish nobody picked is Covered from general funds. */
export async function closeCampaign(
  campaignId: string
): Promise<{ covered: number }> {
  return await db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, campaignId))
      .for("update");
    if (!campaign) {
      throw new HttpError(404, "Campaign not found");
    }
    if (campaign.status !== "open") {
      throw new HttpError(409, "Only an open wishlist can be closed");
    }
    const now = new Date();
    await tx
      .update(giftCampaign)
      .set({ status: "closed", updatedAt: now })
      .where(eq(giftCampaign.id, campaignId));
    // A Wish on Hold stays with its donor; it is Covered if the Hold lapses.
    const covered = await tx
      .update(giftWish)
      .set({ state: "covered", updatedAt: now })
      .where(
        and(
          eq(giftWish.campaignId, campaignId),
          eq(giftWish.state, "available"),
          onList
        )
      )
      .returning({ id: giftWish.id });
    // A company that has not paid gives its Wishes up to general funds.
    await coverUnpaidBlocks(tx, campaignId);
    // Fundraisers end with the wishlist; live ones get their final count.
    await endFundraisers(tx, { campaignId });
    return { covered: covered.length };
  });
}

export interface GiftBuyingGroup {
  bought: number;
  /** Set when a company buys these gifts and delivers them: the line is ticked on arrival. */
  inKind: { blockId: string; companyName: string } | null;
  item: string;
  neighbourhood: string;
  toBuy: number;
  wishes: {
    firstName: string;
    id: string;
    paidByDonor: boolean;
    state: WishState;
    substituteNote: string | null;
  }[];
}

const BUYING_STATES: WishState[] = ["funded", "covered", "bought"];

/** Wishes a company buys itself, so they stay off our own buying lines. */
const inKindBlockIds = db
  .select({ id: giftBlock.id })
  .from(giftBlock)
  .where(eq(giftBlock.kind, "in_kind"));

/** Gifts to buy and bought, by Item and Neighbourhood, with each child for the untick. */
export async function buyingList(
  campaignId: string
): Promise<GiftBuyingGroup[]> {
  const rows = await db
    .select({
      basketId: giftWish.basketId,
      blockId: giftWish.blockId,
      blockKind: giftBlock.kind,
      companyName: giftBlock.companyName,
      firstName: giftWishChild.firstName,
      id: giftWish.id,
      item: giftWish.item,
      neighbourhood: giftWish.neighbourhood,
      state: giftWish.state,
      substituteNote: giftWish.substituteNote,
    })
    .from(giftWish)
    .innerJoin(giftWishChild, eq(giftWishChild.wishId, giftWish.id))
    .leftJoin(giftBlock, eq(giftBlock.id, giftWish.blockId))
    .where(
      and(
        eq(giftWish.campaignId, campaignId),
        inArray(giftWish.state, BUYING_STATES),
        onList
      )
    )
    .orderBy(
      asc(giftWish.neighbourhood),
      asc(giftWish.item),
      asc(giftWishChild.firstName)
    );
  const groups = new Map<string, GiftBuyingGroup>();
  for (const row of rows) {
    const inKind =
      row.blockKind === "in_kind" && row.blockId && row.companyName
        ? { blockId: row.blockId, companyName: row.companyName }
        : null;
    const key = `${row.neighbourhood}\u0000${row.item}\u0000${inKind?.blockId ?? ""}`;
    const group = groups.get(key) ?? {
      bought: 0,
      inKind,
      item: row.item,
      neighbourhood: row.neighbourhood,
      toBuy: 0,
      wishes: [],
    };
    group[row.state === "bought" ? "bought" : "toBuy"] += 1;
    group.wishes.push({
      firstName: row.firstName,
      id: row.id,
      paidByDonor: paidByDonor(row),
      state: row.state,
      substituteNote: row.substituteNote,
    });
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Ticks a line Bought. An in-kind company's line is its own, ticked when its
 * delivery arrives; our lines leave its Wishes out.
 */
export async function markGroupBought(input: {
  campaignId: string;
  inKindBlockId?: string | null;
  item: string;
  neighbourhood: string;
}): Promise<{ bought: number }> {
  const now = new Date();
  const bought = await db
    .update(giftWish)
    .set({ boughtAt: now, state: "bought", updatedAt: now })
    .where(
      and(
        eq(giftWish.campaignId, input.campaignId),
        eq(giftWish.item, input.item),
        eq(giftWish.neighbourhood, input.neighbourhood),
        inArray(giftWish.state, ["funded", "covered"]),
        input.inKindBlockId
          ? eq(giftWish.blockId, input.inKindBlockId)
          : or(
              isNull(giftWish.blockId),
              notInArray(giftWish.blockId, inKindBlockIds)
            ),
        onList
      )
    )
    .returning({ id: giftWish.id });
  if (bought.length === 0) {
    throw new HttpError(409, "Nothing in this group is waiting to be bought");
  }
  return { bought: bought.length };
}

/** One gift of a group was not bought after all: back to Funded or Covered. */
export async function untickBought(wishId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [wish] = await tx
      .select({
        basketId: giftWish.basketId,
        blockId: giftWish.blockId,
        state: giftWish.state,
      })
      .from(giftWish)
      .where(eq(giftWish.id, wishId))
      .for("update");
    if (wish?.state !== "bought") {
      throw new HttpError(409, "This gift is not marked bought");
    }
    await tx
      .update(giftWish)
      .set({
        boughtAt: null,
        // Paid for by a donor's Basket or a company's Block: Funded again.
        state: wish.basketId || wish.blockId ? "funded" : "covered",
        updatedAt: new Date(),
      })
      .where(eq(giftWish.id, wishId));
  });
}

export async function setSubstituteNote(input: {
  note: string | null;
  wishId: string;
}): Promise<void> {
  const updated = await db
    .update(giftWish)
    .set({ substituteNote: input.note || null, updatedAt: new Date() })
    .where(
      and(eq(giftWish.id, input.wishId), inArray(giftWish.state, BUYING_STATES))
    )
    .returning({ id: giftWish.id });
  if (updated.length === 0) {
    throw new HttpError(409, "A note fits only a gift on the buying list");
  }
}

export interface GiftHandoverRow {
  bought: number;
  handedOver: number;
  neighbourhood: string;
  notBought: number;
  total: number;
}

export async function handoverList(
  campaignId: string
): Promise<GiftHandoverRow[]> {
  const rows = await db
    .select({ neighbourhood: giftWish.neighbourhood, state: giftWish.state })
    .from(giftWish)
    .where(and(eq(giftWish.campaignId, campaignId), onList))
    .orderBy(asc(giftWish.neighbourhood));
  const byPlace = new Map<string, GiftHandoverRow>();
  for (const row of rows) {
    const place = byPlace.get(row.neighbourhood) ?? {
      bought: 0,
      handedOver: 0,
      neighbourhood: row.neighbourhood,
      notBought: 0,
      total: 0,
    };
    place.total += 1;
    if (row.state === "bought") {
      place.bought += 1;
    } else if (row.state === "handed_over") {
      place.handedOver += 1;
    } else {
      place.notBought += 1;
    }
    byPlace.set(row.neighbourhood, place);
  }
  return [...byPlace.values()];
}

/**
 * The handover day for one Neighbourhood: every bought gift is Handed over,
 * a gift for an absent child included, since it stays with the centre. When
 * no Wish is left, the Campaign itself is handed over.
 */
export async function markNeighbourhoodHandedOver(input: {
  campaignId: string;
  neighbourhood: string;
}): Promise<{ campaignHandedOver: boolean; handedOver: number }> {
  return await db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, input.campaignId))
      .for("update");
    if (campaign?.status !== "closed") {
      throw new HttpError(409, "Close the wishlist before the handover");
    }
    const here = and(
      eq(giftWish.campaignId, input.campaignId),
      eq(giftWish.neighbourhood, input.neighbourhood),
      onList
    );
    const waiting = await tx
      .select({ id: giftWish.id })
      .from(giftWish)
      .where(
        and(
          here,
          inArray(giftWish.state, ["available", "held", "funded", "covered"])
        )
      );
    if (waiting.length > 0) {
      throw new HttpError(
        409,
        `${waiting.length} ${waiting.length === 1 ? "gift is" : "gifts are"} not bought yet`
      );
    }
    const now = new Date();
    const handedOver = await tx
      .update(giftWish)
      .set({ handedOverAt: now, state: "handed_over", updatedAt: now })
      .where(and(here, eq(giftWish.state, "bought")))
      .returning({ id: giftWish.id });
    if (handedOver.length === 0) {
      throw new HttpError(409, "This Neighbourhood is already handed over");
    }
    const [left] = await tx
      .select({ id: giftWish.id })
      .from(giftWish)
      .where(
        and(
          eq(giftWish.campaignId, input.campaignId),
          ne(giftWish.state, "handed_over"),
          onList
        )
      )
      .limit(1);
    if (!left) {
      await tx
        .update(giftCampaign)
        .set({ status: "handed_over", updatedAt: now })
        .where(eq(giftCampaign.id, input.campaignId));
    }
    return { campaignHandedOver: !left, handedOver: handedOver.length };
  });
}

export interface GiftCard {
  firstName: string;
  signOff: string;
  text: string;
}

const CARD_STATES: WishState[] = ["funded", "covered", "bought", "handed_over"];

/** One Neighbourhood's Cards in handover-list order: by centre, then by child. */
export async function cardsFor(
  campaignId: string,
  neighbourhood: string
): Promise<{ cards: GiftCard[]; title: string }> {
  const campaign = await campaignOf(campaignId);
  const rows = await db
    .select({
      basketId: giftWish.basketId,
      cardText: giftBasketWish.cardText,
      companyGreeting: giftBlock.greetingText,
      companyGreetingApprovedAt: giftBlock.greetingApprovedAt,
      companyName: giftBlock.companyName,
      donorName: giftBasket.donorName,
      firstName: giftWishChild.firstName,
      messageStatus: giftBasketWish.messageStatus,
      signOffKind: giftBasket.signOffKind,
      signOffText: giftBasket.signOffText,
      state: giftWish.state,
    })
    .from(giftWish)
    .innerJoin(giftWishChild, eq(giftWishChild.wishId, giftWish.id))
    .leftJoin(giftBasket, eq(giftBasket.id, giftWish.basketId))
    .leftJoin(giftBlock, eq(giftBlock.id, giftWish.blockId))
    .leftJoin(
      giftBasketWish,
      and(
        eq(giftBasketWish.basketId, giftWish.basketId),
        eq(giftBasketWish.wishId, giftWish.id)
      )
    )
    .where(
      and(
        eq(giftWish.campaignId, campaignId),
        eq(giftWish.neighbourhood, neighbourhood),
        inArray(giftWish.state, CARD_STATES),
        onList
      )
    )
    .orderBy(asc(giftWishChild.centre), asc(giftWishChild.fullName));
  return {
    cards: rows.map((row) =>
      giftCardFor({
        cardText: row.cardText,
        // A Wish still in a Block at Card time was paid by the company.
        company: row.companyName
          ? {
              greeting: row.companyGreetingApprovedAt
                ? row.companyGreeting
                : null,
              name: row.companyName,
            }
          : null,
        donorName: row.donorName,
        firstName: row.firstName,
        messageStatus: row.messageStatus ?? "none",
        paidByDonor: paidByDonor(row),
        signOffKind: row.signOffKind,
        signOffText: row.signOffText,
      })
    ),
    title: campaign.title,
  };
}

const publicUrl = z
  .url()
  .max(500)
  .refine((value) => value.startsWith("https://"), "Use an https link");

export const resultsInputSchema = z.object({
  campaignId: z.uuid(),
  photosUrl: publicUrl,
});
export type ResultsInput = z.infer<typeof resultsInputSchema>;

/** Publishes the totals and the approved photos to the website's feed. */
export async function publishResults(input: ResultsInput): Promise<void> {
  const campaign = await campaignOf(input.campaignId);
  if (campaign.status !== "handed_over") {
    throw new HttpError(409, "Results can be published after the handover");
  }
  const now = new Date();
  await db
    .update(giftCampaign)
    .set({
      photosUrl: input.photosUrl,
      resultsPublishedAt: now,
      updatedAt: now,
    })
    .where(eq(giftCampaign.id, input.campaignId));
}

/** The key in a donor's link to say no to the note after the handover. */
function handoverNoteToken(basketId: string): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(`gift-handover-note:${basketId}`)
    .digest("hex");
}

/** The link the confirmation carries; it opens a page with one button. */
export function handoverNoteOptOutUrl(basketId: string): string {
  const url = new URL("/api/gift-a-smile/handover-note", env.BETTER_AUTH_URL);
  url.searchParams.set("b", basketId);
  url.searchParams.set("t", handoverNoteToken(basketId));
  return url.toString();
}

/** Whether a link's Basket id and key belong together. */
export function validHandoverNoteLink(basketId: string, token: string) {
  // Checked as text first: decoding hex drops a stray trailing character.
  if (!/^[0-9a-f]{64}$/.test(token)) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(token, "hex"),
    Buffer.from(handoverNoteToken(basketId), "hex")
  );
}

/** Records the donor's no. A repeat keeps the first time. */
export async function optOutOfHandoverNote(basketId: string): Promise<void> {
  await db
    .update(giftBasket)
    .set({ handoverNoteOptOutAt: new Date() })
    .where(
      and(eq(giftBasket.id, basketId), isNull(giftBasket.handoverNoteOptOutAt))
    );
}

/**
 * A Basket that may get the note: its payment was kept, the notice its
 * donor accepted said the note would come, and the donor has not said no.
 */
export const handoverNoteDue = and(
  inArray(giftBasket.status, ["paid", "partly_refunded"]),
  isNull(giftBasket.handoverNoteOptOutAt),
  sql`${giftBasket.noticeVersion} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'`,
  gt(giftBasket.noticeVersion, GIFT_NOTICE_BEFORE_HANDOVER_NOTE)
);

/** Queues the one delivery note for every donor who is due it. */
export async function sendDeliveryNotes(
  campaignId: string
): Promise<{ queued: number }> {
  return await db.transaction(async (tx) => {
    const [campaign] = await tx
      .select()
      .from(giftCampaign)
      .where(eq(giftCampaign.id, campaignId))
      .for("update");
    if (!campaign?.resultsPublishedAt) {
      throw new HttpError(409, "Publish the results first");
    }
    if (campaign.deliveryNoteSentAt) {
      throw new HttpError(409, "The delivery note has already been sent");
    }
    const baskets = await tx
      .select({ id: giftBasket.id })
      .from(giftBasket)
      .where(and(eq(giftBasket.campaignId, campaignId), handoverNoteDue));
    for (const basket of baskets) {
      await enqueue(
        "gift-a-smile-delivery-note",
        { basketId: basket.id },
        { db: inTransaction(tx), singletonKey: basket.id }
      );
    }
    await tx
      .update(giftCampaign)
      .set({ deliveryNoteSentAt: new Date() })
      .where(eq(giftCampaign.id, campaignId));
    return { queued: baskets.length };
  });
}
