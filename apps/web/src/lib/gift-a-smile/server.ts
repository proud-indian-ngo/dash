import { db } from "@pi-dash/db";
import {
  giftBlock,
  giftCampaign,
  giftItem,
  giftWish,
  giftWishChild,
} from "@pi-dash/db/schema/private/gift-a-smile";
import {
  generateWishPublicId,
  isImportableWishRow,
  reviewWishImport,
  wishRepeatKey,
  type WishImportReview,
  type WishState,
  wishStateValues,
} from "@pi-dash/shared/gift-a-smile";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { uuidv7 } from "uuidv7";

import { HttpError } from "@/lib/http-error";
import { CsvParseError, parseCsv } from "@/lib/income-import/parse-csv";

import { listPhotos } from "./images";
import type {
  CampaignInput,
  GiftCampaignView,
  GiftWishRow,
  ItemInput,
  WishInput,
} from "./schema";
import { SAME_AS_LISTED } from "./schema";

/**
 * Gift a Smile reads and writes for the dashboard. Callers check
 * `gift_a_smile.manage` first; nothing here is reachable from the public API.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const onList = isNull(giftWish.withdrawnAt);

/** The Campaign row, locked so two coordinators' changes run one at a time. */
async function lockCampaign(tx: Tx, campaignId: string) {
  const [campaign] = await tx
    .select()
    .from(giftCampaign)
    .where(eq(giftCampaign.id, campaignId))
    .for("update");
  if (!campaign) {
    throw new HttpError(404, "Campaign not found");
  }
  return campaign;
}

/** The season being run: the newest Campaign. */
export async function getCurrentCampaign(): Promise<GiftCampaignView | null> {
  const [campaign] = await db
    .select()
    .from(giftCampaign)
    .orderBy(desc(giftCampaign.createdAt))
    .limit(1);
  if (!campaign) {
    return null;
  }
  const [items, byState, byItem] = await Promise.all([
    db
      .select()
      .from(giftItem)
      .where(eq(giftItem.campaignId, campaign.id))
      .orderBy(giftItem.name),
    db
      .select({ state: giftWish.state, total: count() })
      .from(giftWish)
      .where(and(eq(giftWish.campaignId, campaign.id), onList))
      .groupBy(giftWish.state),
    db
      .select({ item: giftWish.item, total: count() })
      .from(giftWish)
      .where(and(eq(giftWish.campaignId, campaign.id), onList))
      .groupBy(giftWish.item),
  ]);
  const wishCounts = Object.fromEntries(
    wishStateValues.map((state) => [state, 0])
  ) as Record<WishState, number>;
  for (const row of byState) {
    wishCounts[row.state] = row.total;
  }
  const itemCounts = new Map(byItem.map((row) => [row.item, row.total]));
  return {
    closesAt: campaign.closesAt.getTime(),
    deliveryNoteSentAt: campaign.deliveryNoteSentAt?.getTime() ?? null,
    handoverDates: campaign.handoverDates,
    photosUrl: campaign.photosUrl,
    programmeId: campaign.programmeId,
    photos: await listPhotos(campaign.id),
    resultsPublishedAt: campaign.resultsPublishedAt?.getTime() ?? null,
    id: campaign.id,
    items: items.map((item) => ({
      id: item.id,
      name: item.name,
      pricePaise: item.pricePaise,
      wishCount: itemCounts.get(item.name) ?? 0,
    })),
    opensAt: campaign.opensAt.getTime(),
    slug: campaign.slug,
    status: campaign.status,
    title: campaign.title,
    wishCounts,
  };
}

export async function saveCampaign(
  input: CampaignInput,
  userId: string
): Promise<{ campaignId: string }> {
  const now = new Date();
  const fields = {
    closesAt: new Date(input.closesAt),
    handoverDates: [...input.handoverDates].sort(),
    opensAt: new Date(input.opensAt),
    programmeId: input.programmeId,
    slug: input.slug,
    title: input.title,
    updatedAt: now,
  };
  await db.transaction(async (tx) => {
    const [slugOwner] = await tx
      .select({ id: giftCampaign.id })
      .from(giftCampaign)
      .where(
        and(eq(giftCampaign.slug, input.slug), ne(giftCampaign.id, input.id))
      );
    if (slugOwner) {
      throw new HttpError(409, "Another Campaign already uses this short name");
    }
    if (input.mode === "update") {
      const campaign = await lockCampaign(tx, input.id);
      if (campaign.status === "handed_over") {
        throw new HttpError(409, "This Campaign is finished");
      }
      await tx
        .update(giftCampaign)
        .set(fields)
        .where(eq(giftCampaign.id, input.id));
      return;
    }
    // One season at a time: the feed and every screen read the newest Campaign.
    const [running] = await tx
      .select({ id: giftCampaign.id })
      .from(giftCampaign)
      .where(ne(giftCampaign.status, "handed_over"))
      .limit(1);
    if (running) {
      throw new HttpError(
        409,
        "Finish the current Campaign before starting a new one"
      );
    }
    await tx
      .insert(giftCampaign)
      .values({ ...fields, createdAt: now, createdBy: userId, id: input.id });
  });
  return { campaignId: input.id };
}

/**
 * Opens the wishlist, or takes it back to draft. Opened ahead of its opening
 * time it goes live then (`publicCampaignStatus`). Going back to draft is
 * allowed only while every Wish is still Available, leaving out those a
 * company buys itself, which are Funded from the import.
 */
export async function setWishlistOpen(input: {
  campaignId: string;
  open: boolean;
}): Promise<void> {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, input.campaignId);
    const expected = input.open ? "draft" : "open";
    if (campaign.status !== expected) {
      throw new HttpError(
        409,
        input.open
          ? "Only a draft wishlist can be opened"
          : "Only an open wishlist can go back to draft"
      );
    }
    const states = await tx
      .select({ state: giftWish.state, total: count() })
      .from(giftWish)
      .leftJoin(giftBlock, eq(giftBlock.id, giftWish.blockId))
      .where(
        and(
          eq(giftWish.campaignId, campaign.id),
          onList,
          input.open
            ? undefined
            : or(isNull(giftBlock.kind), ne(giftBlock.kind, "in_kind"))
        )
      )
      .groupBy(giftWish.state);
    if (input.open && states.length === 0) {
      throw new HttpError(409, "Add Wishes before opening the wishlist");
    }
    if (!input.open && states.some((row) => row.state !== "available")) {
      throw new HttpError(
        409,
        "A donor has already picked a Wish, so the wishlist can't go back to draft"
      );
    }
    await tx
      .update(giftCampaign)
      .set({ status: input.open ? "open" : "draft", updatedAt: new Date() })
      .where(eq(giftCampaign.id, campaign.id));
  });
}

/**
 * Adds an Item or changes its name or price. A rename follows every Wish for
 * the Item; a new price reaches only Wishes still Available, because a Held
 * or Funded Wish keeps the price its donor saw.
 */
export async function saveItem(input: ItemInput): Promise<void> {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (campaign.status === "closed" || campaign.status === "handed_over") {
      throw new HttpError(409, "The wishlist is closed");
    }
    const [clash] = await tx
      .select({ id: giftItem.id })
      .from(giftItem)
      .where(
        and(
          eq(giftItem.campaignId, campaign.id),
          sql`lower(${giftItem.name}) = ${input.name.toLowerCase()}`,
          ne(giftItem.id, input.id)
        )
      );
    if (clash) {
      throw new HttpError(409, "The Campaign already has this Item");
    }
    const [existing] = await tx
      .select()
      .from(giftItem)
      .where(
        and(eq(giftItem.id, input.id), eq(giftItem.campaignId, campaign.id))
      );
    if (!existing) {
      await tx.insert(giftItem).values({
        campaignId: campaign.id,
        id: input.id,
        name: input.name,
        pricePaise: input.pricePaise,
      });
      return;
    }
    await tx
      .update(giftItem)
      .set({ name: input.name, pricePaise: input.pricePaise })
      .where(eq(giftItem.id, existing.id));
    const ofItem = and(
      eq(giftWish.campaignId, campaign.id),
      eq(giftWish.item, existing.name)
    );
    if (existing.pricePaise !== input.pricePaise) {
      await tx
        .update(giftWish)
        .set({ pricePaise: input.pricePaise, updatedAt: new Date() })
        .where(and(ofItem, eq(giftWish.state, "available")));
    }
    if (existing.name !== input.name) {
      await tx.update(giftWish).set({ item: input.name }).where(ofItem);
    }
  });
}

export async function deleteItem(input: {
  campaignId: string;
  itemId: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, input.campaignId);
    const [item] = await tx
      .select()
      .from(giftItem)
      .where(
        and(eq(giftItem.id, input.itemId), eq(giftItem.campaignId, campaign.id))
      );
    if (!item) {
      throw new HttpError(404, "Item not found");
    }
    const [used] = await tx
      .select({ id: giftWish.id })
      .from(giftWish)
      .where(
        and(
          eq(giftWish.campaignId, campaign.id),
          eq(giftWish.item, item.name),
          onList
        )
      )
      .limit(1);
    if (used) {
      throw new HttpError(409, "Wishes on the list use this Item");
    }
    await tx.delete(giftItem).where(eq(giftItem.id, item.id));
  });
}

/** Stands in for a child's name once retention has deleted it. */
const DELETED_CHILD_NAME = "Name deleted";

/**
 * Every Wish of the Campaign with the child's details, for coordinators. The
 * Wishes outlive those details, which retention deletes.
 */
export async function listWishes(campaignId: string): Promise<GiftWishRow[]> {
  const rows = await db
    .select({
      age: giftWish.age,
      basketId: giftWish.basketId,
      centre: giftWishChild.centre,
      className: giftWishChild.className,
      firstName: giftWishChild.firstName,
      fullName: giftWishChild.fullName,
      gender: giftWishChild.gender,
      id: giftWish.id,
      item: giftWish.item,
      neighbourhood: giftWish.neighbourhood,
      pricePaise: giftWish.pricePaise,
      publicId: giftWish.publicId,
      state: giftWish.state,
      withdrawnAt: giftWish.withdrawnAt,
    })
    .from(giftWish)
    .leftJoin(giftWishChild, eq(giftWishChild.wishId, giftWish.id))
    .where(eq(giftWish.campaignId, campaignId))
    .orderBy(giftWish.neighbourhood, giftWishChild.fullName);
  return rows.map(({ basketId, withdrawnAt, ...row }) => ({
    ...row,
    centre: row.centre ?? "",
    className: row.className ?? "",
    firstName: row.firstName ?? DELETED_CHILD_NAME,
    fullName: row.fullName ?? DELETED_CHILD_NAME,
    gender: row.gender ?? "",
    paidByDonor: basketId !== null && row.state !== "held",
    withdrawn: withdrawnAt !== null,
  }));
}

/** Children with a Wish on the list, to spot the same child twice. */
async function childrenOnList(
  tx: Tx,
  campaignId: string,
  exceptWishId?: string
) {
  return await tx
    .select({
      age: giftWish.age,
      centre: giftWishChild.centre,
      className: giftWishChild.className,
      fullName: giftWishChild.fullName,
      gender: giftWishChild.gender,
      item: giftWish.item,
    })
    .from(giftWishChild)
    .innerJoin(giftWish, eq(giftWish.id, giftWishChild.wishId))
    .where(
      and(
        eq(giftWish.campaignId, campaignId),
        onList,
        exceptWishId ? ne(giftWish.id, exceptWishId) : undefined
      )
    );
}

/** Public ids no Wish uses yet, one per requested Wish. */
async function freshPublicIds(tx: Tx, howMany: number): Promise<string[]> {
  const ids = new Set<string>();
  while (ids.size < howMany) {
    const batch = new Set<string>();
    while (ids.size + batch.size < howMany) {
      const id = generateWishPublicId();
      if (!ids.has(id)) {
        batch.add(id);
      }
    }
    const taken = await tx
      .select({ publicId: giftWish.publicId })
      .from(giftWish)
      .where(inArray(giftWish.publicId, [...batch]));
    for (const row of taken) {
      batch.delete(row.publicId);
    }
    for (const id of batch) {
      ids.add(id);
    }
  }
  return [...ids];
}

/** Adds one Wish or corrects it. A Wish past Available keeps its Item and price. */
export async function saveWish(input: WishInput): Promise<void> {
  await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, input.campaignId);
    if (campaign.status === "handed_over") {
      throw new HttpError(409, "This Campaign is finished");
    }
    const [item] = await tx
      .select()
      .from(giftItem)
      .where(
        and(eq(giftItem.id, input.itemId), eq(giftItem.campaignId, campaign.id))
      );
    if (!item) {
      throw new HttpError(400, "Pick an Item from the Campaign's list");
    }
    const others = await childrenOnList(
      tx,
      campaign.id,
      input.mode === "update" ? input.id : undefined
    );
    const key = wishRepeatKey({ ...input, item: item.name });
    if (!input.sameAsListed && others.some((c) => wishRepeatKey(c) === key)) {
      throw new HttpError(409, SAME_AS_LISTED);
    }
    const now = new Date();
    const child = {
      centre: input.centre,
      className: input.className,
      firstName: input.firstName,
      fullName: input.fullName,
      gender: input.gender,
    };

    if (input.mode === "create") {
      if (campaign.status === "closed") {
        throw new HttpError(409, "The wishlist is closed");
      }
      const [publicId] = await freshPublicIds(tx, 1);
      if (!publicId) {
        throw new Error("No public id generated");
      }
      await tx.insert(giftWish).values({
        age: input.age,
        campaignId: campaign.id,
        createdAt: now,
        id: input.id,
        item: item.name,
        neighbourhood: input.neighbourhood,
        pricePaise: item.pricePaise,
        publicId,
        updatedAt: now,
      });
      await tx.insert(giftWishChild).values({ ...child, wishId: input.id });
      return;
    }

    const [wish] = await tx
      .select()
      .from(giftWish)
      .where(
        and(eq(giftWish.id, input.id), eq(giftWish.campaignId, campaign.id))
      )
      .for("update");
    if (!wish) {
      throw new HttpError(404, "Wish not found");
    }
    if (wish.withdrawnAt) {
      throw new HttpError(409, "This Wish was withdrawn");
    }
    const itemChanged = wish.item !== item.name;
    if (itemChanged && wish.state !== "available") {
      throw new HttpError(
        409,
        "The Item can be changed only while the Wish is Available"
      );
    }
    await tx
      .update(giftWish)
      .set({
        age: input.age,
        neighbourhood: input.neighbourhood,
        updatedAt: now,
        ...(itemChanged
          ? { item: item.name, pricePaise: item.pricePaise }
          : {}),
      })
      .where(eq(giftWish.id, wish.id));
    await tx
      .update(giftWishChild)
      .set(child)
      .where(eq(giftWishChild.wishId, wish.id));
  });
}

/** Takes an Available Wish off the list. The row stays, out of every count. */
export async function withdrawWish(wishId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [wish] = await tx
      .select()
      .from(giftWish)
      .where(eq(giftWish.id, wishId))
      .for("update");
    if (!wish) {
      throw new HttpError(404, "Wish not found");
    }
    if (wish.withdrawnAt) {
      return;
    }
    if (wish.state !== "available") {
      throw new HttpError(409, "Only an Available Wish can be withdrawn");
    }
    const now = new Date();
    await tx
      .update(giftWish)
      .set({ updatedAt: now, withdrawnAt: now })
      .where(eq(giftWish.id, wish.id));
  });
}

/** The companies that buy their gifts themselves; the import's Company column names one. */
async function inKindBlocks(tx: Tx, campaignId: string) {
  return await tx
    .select({ companyName: giftBlock.companyName, id: giftBlock.id })
    .from(giftBlock)
    .where(
      and(
        eq(giftBlock.campaignId, campaignId),
        eq(giftBlock.kind, "in_kind"),
        isNull(giftBlock.cancelledAt)
      )
    );
}

async function reviewCsv(
  tx: Tx,
  campaignId: string,
  csv: string
): Promise<WishImportReview> {
  let parsed: ReturnType<typeof parseCsv>;
  try {
    parsed = parseCsv(csv);
  } catch (error) {
    if (error instanceof CsvParseError) {
      throw new HttpError(400, error.message);
    }
    throw error;
  }
  const [items, existingChildren, companies] = await Promise.all([
    tx.select().from(giftItem).where(eq(giftItem.campaignId, campaignId)),
    childrenOnList(tx, campaignId),
    inKindBlocks(tx, campaignId),
  ]);
  return reviewWishImport({
    companies: companies.map((block) => block.companyName),
    existingChildren,
    headers: parsed.headers,
    items,
    rowIssues: parsed.rowIssues,
    rows: parsed.rows,
  });
}

function assertImportOpen(status: string) {
  if (status !== "draft") {
    throw new HttpError(
      409,
      "The sheet is imported before the wishlist opens. Add Wishes one at a time now"
    );
  }
}

/** What importing the sheet would do. Saves nothing. */
export async function previewWishImport(input: {
  campaignId: string;
  csv: string;
}): Promise<WishImportReview> {
  return await db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, input.campaignId));
    if (!campaign) {
      throw new HttpError(404, "Campaign not found");
    }
    assertImportOpen(campaign.status);
    return await reviewCsv(tx, input.campaignId, input.csv);
  });
}

/**
 * Imports the rows the preview showed as importable. The sheet is checked
 * again here, and the import is refused if that no longer matches what the
 * coordinator confirmed (the Item list or the Wishes changed meanwhile).
 */
export async function confirmWishImport(input: {
  campaignId: string;
  csv: string;
  expectedImportable: number;
}): Promise<{ imported: number; skipped: number }> {
  return await db.transaction(async (tx) => {
    const campaign = await lockCampaign(tx, input.campaignId);
    assertImportOpen(campaign.status);
    const review = await reviewCsv(tx, campaign.id, input.csv);
    if (review.missingColumns.length > 0) {
      throw new HttpError(400, "The sheet is missing columns");
    }
    const rows = review.rows.filter(isImportableWishRow);
    if (rows.length !== input.expectedImportable || rows.length === 0) {
      throw new HttpError(
        409,
        "The list changed since the preview. Check the preview again"
      );
    }
    const publicIds = await freshPublicIds(tx, rows.length);
    const blockOf = new Map(
      (await inKindBlocks(tx, campaign.id)).map((block) => [
        block.companyName,
        block.id,
      ])
    );
    const now = new Date();
    const wishes = rows.map((row, index) => {
      const blockId = row.company ? blockOf.get(row.company) : undefined;
      const pricePaise = row.pricePaise ?? 0;
      return {
        age: row.age ?? 0,
        campaignId: campaign.id,
        createdAt: now,
        id: uuidv7(),
        item: row.item,
        neighbourhood: row.neighbourhood,
        pricePaise,
        publicId: publicIds[index] ?? "",
        updatedAt: now,
        // The company buys this gift itself: Funded from the start.
        ...(blockId
          ? {
              blockId,
              paidPricePaise: pricePaise,
              state: "funded" as const,
            }
          : {}),
      };
    });
    const BATCH = 500;
    for (let start = 0; start < wishes.length; start += BATCH) {
      const slice = wishes.slice(start, start + BATCH);
      await tx.insert(giftWish).values(slice);
      await tx.insert(giftWishChild).values(
        slice.map((wish, offset) => {
          const row = rows[start + offset];
          if (!row) {
            throw new Error("Import row missing");
          }
          return {
            centre: row.centre,
            className: row.className,
            firstName: row.firstName,
            fullName: row.fullName,
            gender: row.gender,
            wishId: wish.id,
          };
        })
      );
    }
    for (const blockId of new Set(blockOf.values())) {
      await tx
        .update(giftBlock)
        .set({
          amountPaise: sql`(select coalesce(sum(${giftWish.pricePaise}), 0) from ${giftWish} where ${giftWish.blockId} = ${blockId})`,
          updatedAt: now,
          wishCount: sql`(select count(*) from ${giftWish} where ${giftWish.blockId} = ${blockId})`,
        })
        .where(eq(giftBlock.id, blockId));
    }
    return {
      imported: rows.length,
      skipped: review.rows.length - rows.length,
    };
  });
}
