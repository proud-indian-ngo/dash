import { db } from "@pi-dash/db";
import {
  encryptSecret,
  hasEncryptionKey,
  revealSecret,
} from "@pi-dash/db/encryption";
import {
  giftBlock,
  giftCampaign,
  giftFundraiser,
  giftWish,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { hasSpreadsheetFormulaPrefix } from "@pi-dash/shared/spreadsheet";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import { uuidv7 } from "uuidv7";
import z from "zod";

import { PAN_PATTERN } from "@/lib/donor-schema";
import { HttpError } from "@/lib/http-error";

import { currentItemPrice } from "./checkout";
import { giftLogoUrl } from "./images";

/**
 * Server-only. Company Blocks: Wishes assigned to a company that pays by
 * bank transfer, or that buys the gifts itself (in kind). Rules:
 * docs/architecture/gift-a-smile-fundraisers.md#company-blocks.
 */

const noFormula = (value: string) => !hasSpreadsheetFormulaPrefix(value);
const FORMULA_MESSAGE = "Cannot begin with =, +, - or @";
const line = (max: number) =>
  z.string().trim().min(1).max(max).refine(noFormula, FORMULA_MESSAGE);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date");

export const blockInputSchema = z.object({
  campaignId: z.uuid(),
  commitmentDate: day,
  commitmentReference: line(200),
  companyName: line(160),
  /** Empty for Wishes from any Neighbourhood. */
  neighbourhood: z.string().trim().max(120).nullish(),
  wishCount: z.number().int().min(1).max(500),
});

/**
 * Records a company's written commitment and assigns it that many Available
 * Wishes, Held so no donor can pick them. All or nothing: a company is never
 * told a number the list cannot give.
 */
export async function createBlock(
  input: z.infer<typeof blockInputSchema>
): Promise<{ amountPaise: number; id: string }> {
  return await db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, input.campaignId))
      .for("update");
    if (campaign?.status !== "draft" && campaign?.status !== "open") {
      throw new HttpError(
        409,
        "Blocks are assigned before the wishlist closes"
      );
    }
    const free = await tx
      .select({ id: giftWish.id, pricePaise: giftWish.pricePaise })
      .from(giftWish)
      .where(
        and(
          eq(giftWish.campaignId, input.campaignId),
          eq(giftWish.state, "available"),
          isNull(giftWish.withdrawnAt),
          input.neighbourhood
            ? eq(giftWish.neighbourhood, input.neighbourhood)
            : undefined
        )
      )
      .orderBy(asc(giftWish.neighbourhood), asc(giftWish.publicId))
      .limit(input.wishCount)
      .for("update");
    if (free.length < input.wishCount) {
      throw new HttpError(
        409,
        `Only ${free.length} ${free.length === 1 ? "Wish is" : "Wishes are"} Available${input.neighbourhood ? " there" : ""}`
      );
    }
    const now = new Date();
    const id = uuidv7();
    const amountPaise = free.reduce((sum, wish) => sum + wish.pricePaise, 0);
    await tx.insert(giftBlock).values({
      amountPaise,
      campaignId: input.campaignId,
      commitmentDate: input.commitmentDate,
      commitmentReference: input.commitmentReference,
      companyName: input.companyName,
      createdAt: now,
      id,
      updatedAt: now,
      wishCount: free.length,
    });
    for (const wish of free) {
      await tx
        .update(giftWish)
        .set({ blockId: id, state: "held", updatedAt: now })
        .where(eq(giftWish.id, wish.id));
    }
    return { amountPaise, id };
  });
}

export const inKindBlockInputSchema = blockInputSchema.pick({
  campaignId: true,
  commitmentDate: true,
  commitmentReference: true,
  companyName: true,
});

/**
 * Records a company that buys the gifts and has them delivered. It starts
 * with no Wishes: the import gives it the children the company chose, by the
 * Company column, so the name must not repeat among the Campaign's in-kind
 * Blocks.
 */
export async function createInKindBlock(
  input: z.infer<typeof inKindBlockInputSchema>
): Promise<{ id: string }> {
  return await db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, input.campaignId))
      .for("update");
    if (campaign?.status !== "draft") {
      throw new HttpError(
        409,
        "An in-kind Block gets its Wishes from the import, before the wishlist opens"
      );
    }
    const [same] = await tx
      .select({ id: giftBlock.id })
      .from(giftBlock)
      .where(
        and(
          eq(giftBlock.campaignId, input.campaignId),
          eq(giftBlock.kind, "in_kind"),
          isNull(giftBlock.cancelledAt),
          sql`lower(${giftBlock.companyName}) = lower(${input.companyName})`
        )
      );
    if (same) {
      throw new HttpError(409, "That company already has an in-kind Block");
    }
    const now = new Date();
    const id = uuidv7();
    await tx.insert(giftBlock).values({
      amountPaise: 0,
      campaignId: input.campaignId,
      commitmentDate: input.commitmentDate,
      commitmentReference: input.commitmentReference,
      companyName: input.companyName,
      createdAt: now,
      id,
      kind: "in_kind",
      updatedAt: now,
      wishCount: 0,
    });
    return { id };
  });
}

/** The AAD of a Block's PAN: the value opens only on its own row. */
const blockPanContext = (blockId: string) => `gift_block.pan:${blockId}`;

export interface GiftBlockRow {
  amountPaise: number;
  bankReference: string | null;
  /** The company withdrew before paying; its Wishes went back on the list. */
  cancelled: boolean;
  commitmentDate: string;
  commitmentReference: string;
  companyName: string;
  fundraiserSlug: string | null;
  greetingApproved: boolean;
  greetingText: string | null;
  id: string;
  /** The company buys the gifts and has them delivered: no transfer. */
  inKind: boolean;
  logoUrl: string | null;
  /** The PAN's last four characters, for finance only; the rest takes an audited reveal. */
  panLast4: string | null;
  receivedOn: string | null;
  /** Wishes still in the Block; fewer than `wishCount` after an unpaid close. */
  wishes: number;
}

export async function listBlocks(
  campaignId: string,
  canSeePan: boolean
): Promise<GiftBlockRow[]> {
  const rows = await db
    .select({
      block: giftBlock,
      fundraiserSlug: giftFundraiser.slug,
      wishes: count(giftWish.id),
    })
    .from(giftBlock)
    .leftJoin(giftFundraiser, eq(giftFundraiser.id, giftBlock.fundraiserId))
    .leftJoin(
      giftWish,
      and(eq(giftWish.blockId, giftBlock.id), isNull(giftWish.withdrawnAt))
    )
    .where(eq(giftBlock.campaignId, campaignId))
    .groupBy(giftBlock.id, giftFundraiser.slug)
    .orderBy(desc(giftBlock.createdAt));
  return rows.map(({ block, fundraiserSlug, wishes }) => ({
    amountPaise: block.amountPaise,
    bankReference: block.bankReference,
    cancelled: block.cancelledAt !== null,
    commitmentDate: block.commitmentDate,
    commitmentReference: block.commitmentReference,
    companyName: block.companyName,
    fundraiserSlug,
    greetingApproved: block.greetingApprovedAt !== null,
    greetingText: block.greetingText,
    id: block.id,
    inKind: block.kind === "in_kind",
    logoUrl: block.logoKey ? giftLogoUrl(block.id, block.logoKey) : null,
    panLast4: canSeePan ? block.panLast4 : null,
    receivedOn: block.receivedOn,
    wishes,
  }));
}

async function changed(rows: { id: string }[]) {
  if (rows.length === 0) {
    throw new HttpError(404, "Block not found");
  }
}

/** Saves the company's words for its Cards. New words need approving again. */
export async function setBlockGreeting(
  id: string,
  text: string | null
): Promise<void> {
  await changed(
    await db
      .update(giftBlock)
      .set({
        greetingApprovedAt: null,
        greetingText: text || null,
        updatedAt: new Date(),
      })
      .where(eq(giftBlock.id, id))
      .returning({ id: giftBlock.id })
  );
}

export async function approveBlockGreeting(id: string): Promise<void> {
  const now = new Date();
  const approved = await db
    .update(giftBlock)
    .set({ greetingApprovedAt: now, updatedAt: now })
    .where(and(eq(giftBlock.id, id), ne(giftBlock.greetingText, "")))
    .returning({ id: giftBlock.id });
  if (approved.length === 0) {
    throw new HttpError(409, "Enter the greeting before approving it");
  }
}

export const blockTransferSchema = z.object({
  bankReference: line(120),
  id: z.uuid(),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(PAN_PATTERN, "Enter a valid PAN")
    .nullish(),
  receivedOn: day,
});

/**
 * Finance records the bank transfer: the Block's Wishes become Funded. The
 * donation and its 80G receipt are recorded under Income, by the bank
 * statement match or by hand, as for any bank transfer.
 */
export async function recordBlockTransfer(
  input: z.infer<typeof blockTransferSchema>
): Promise<{ funded: number }> {
  return await db.transaction(async (tx) => {
    const [block] = await tx
      .select({
        cancelledAt: giftBlock.cancelledAt,
        kind: giftBlock.kind,
        receivedOn: giftBlock.receivedOn,
      })
      .from(giftBlock)
      .where(eq(giftBlock.id, input.id))
      .for("update");
    if (!block) {
      throw new HttpError(404, "Block not found");
    }
    if (block.cancelledAt) {
      throw new HttpError(409, "This Block was cancelled");
    }
    if (block.kind === "in_kind") {
      throw new HttpError(
        409,
        "This company buys the gifts itself: there is no transfer"
      );
    }
    if (block.receivedOn) {
      throw new HttpError(409, "This Block's transfer is already recorded");
    }
    // A PAN is stored encrypted or not at all.
    if (input.pan && !hasEncryptionKey()) {
      throw new HttpError(
        409,
        "A PAN cannot be stored here: DATA_ENCRYPTION_KEY is not set"
      );
    }
    const now = new Date();
    const funded = await tx
      .update(giftWish)
      .set({
        paidPricePaise: sql`${giftWish.pricePaise}`,
        state: "funded",
        updatedAt: now,
      })
      .where(and(eq(giftWish.blockId, input.id), eq(giftWish.state, "held")))
      .returning({ id: giftWish.id });
    if (funded.length === 0) {
      throw new HttpError(
        409,
        "This Block has no Wishes left: they were Covered when the wishlist closed"
      );
    }
    await tx
      .update(giftBlock)
      .set({
        bankReference: input.bankReference,
        pan: input.pan
          ? encryptSecret(input.pan, blockPanContext(input.id))
          : null,
        panLast4: input.pan ? input.pan.slice(-4) : null,
        receivedOn: input.receivedOn,
        updatedAt: now,
      })
      .where(eq(giftBlock.id, input.id));
    return { funded: funded.length };
  });
}

/** The full PAN, for the audited reveal. Null when none was recorded. */
export async function revealBlockPan(id: string): Promise<string | null> {
  const [block] = await db
    .select({ pan: giftBlock.pan })
    .from(giftBlock)
    .where(eq(giftBlock.id, id));
  if (!block) {
    throw new HttpError(404, "Block not found");
  }
  return block.pan ? revealSecret(block.pan, blockPanContext(id)) : null;
}

/**
 * The company withdrew before paying, or before its gifts arrived. Its Wishes
 * go back on the list at their Items' prices while the wishlist is open;
 * after close they are Covered, as an unpaid Block's are. The row stays as
 * the record.
 */
export async function cancelBlock(id: string): Promise<{ freed: number }> {
  return await db.transaction(async (tx) => {
    const [block] = await tx
      .select({
        campaignId: giftBlock.campaignId,
        cancelledAt: giftBlock.cancelledAt,
        kind: giftBlock.kind,
        receivedOn: giftBlock.receivedOn,
      })
      .from(giftBlock)
      .where(eq(giftBlock.id, id))
      .for("update");
    if (!block) {
      throw new HttpError(404, "Block not found");
    }
    if (block.cancelledAt) {
      throw new HttpError(409, "This Block was already cancelled");
    }
    if (block.receivedOn) {
      throw new HttpError(409, "This Block is paid and cannot be cancelled");
    }
    // An in-kind Block's Wishes are Funded from the start; once a gift has
    // arrived the company has given it.
    const inKind = block.kind === "in_kind";
    if (inKind) {
      const [arrived] = await tx
        .select({ id: giftWish.id })
        .from(giftWish)
        .where(
          and(
            eq(giftWish.blockId, id),
            inArray(giftWish.state, ["bought", "handed_over"])
          )
        )
        .limit(1);
      if (arrived) {
        throw new HttpError(
          409,
          "Some of this company's gifts have arrived: the Block cannot be cancelled"
        );
      }
    }
    const [campaign] = await tx
      .select({ status: giftCampaign.status })
      .from(giftCampaign)
      .where(eq(giftCampaign.id, block.campaignId));
    const open = campaign?.status === "draft" || campaign?.status === "open";
    const now = new Date();
    const freed = await tx
      .update(giftWish)
      .set({
        blockId: null,
        paidPricePaise: null,
        ...(open ? { pricePaise: currentItemPrice } : {}),
        state: open ? "available" : "covered",
        updatedAt: now,
      })
      .where(
        and(
          eq(giftWish.blockId, id),
          eq(giftWish.state, inKind ? "funded" : "held")
        )
      )
      .returning({ id: giftWish.id });
    await tx
      .update(giftBlock)
      .set({ cancelledAt: now, fundraiserId: null, updatedAt: now })
      .where(eq(giftBlock.id, id));
    return { freed: freed.length };
  });
}

export const blockFundraiserSchema = z.object({
  /** Empty to unlink. */
  fundraiserSlug: z.string().trim().max(80).nullish(),
  id: z.uuid(),
});

/** Makes a Fundraiser the company's: it then shows the name, logo and Block. */
export async function linkBlockFundraiser(
  input: z.infer<typeof blockFundraiserSchema>
): Promise<void> {
  await db.transaction(async (tx) => {
    const [block] = await tx
      .select({ campaignId: giftBlock.campaignId })
      .from(giftBlock)
      .where(eq(giftBlock.id, input.id))
      .for("update");
    if (!block) {
      throw new HttpError(404, "Block not found");
    }
    let fundraiserId: string | null = null;
    if (input.fundraiserSlug) {
      const [fundraiser] = await tx
        .select({ id: giftFundraiser.id })
        .from(giftFundraiser)
        .where(
          and(
            eq(giftFundraiser.campaignId, block.campaignId),
            eq(giftFundraiser.slug, input.fundraiserSlug)
          )
        );
      if (!fundraiser) {
        throw new HttpError(409, "No Fundraiser has that link name");
      }
      fundraiserId = fundraiser.id;
    }
    await tx
      .update(giftBlock)
      .set({
        fundraiserId,
        updatedAt: new Date(),
      })
      .where(eq(giftBlock.id, input.id));
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * At close a Block the company has not paid gives its Wishes up: they are
 * Covered from general funds, so no child waits on a transfer.
 */
export async function coverUnpaidBlocks(
  tx: Tx,
  campaignId: string
): Promise<number> {
  const covered = await tx
    .update(giftWish)
    .set({ blockId: null, state: "covered", updatedAt: new Date() })
    .where(
      and(
        eq(giftWish.campaignId, campaignId),
        eq(giftWish.state, "held"),
        sql`${giftWish.blockId} is not null`
      )
    )
    .returning({ id: giftWish.id });
  return covered.length;
}

const csvCell = (value: number | string) => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/**
 * The Block as a CSV for the company's CSR file: one line per Wish with the
 * public facts and the price. No child's name or centre.
 */
export async function blockExport(
  id: string
): Promise<{ companyName: string; csv: string } | null> {
  const [block] = await db.select().from(giftBlock).where(eq(giftBlock.id, id));
  if (!block) {
    return null;
  }
  const wishes = await db
    .select({
      age: giftWish.age,
      item: giftWish.item,
      neighbourhood: giftWish.neighbourhood,
      pricePaise: giftWish.pricePaise,
      publicId: giftWish.publicId,
      state: giftWish.state,
    })
    .from(giftWish)
    .where(and(eq(giftWish.blockId, id), isNull(giftWish.withdrawnAt)))
    .orderBy(asc(giftWish.neighbourhood), asc(giftWish.publicId));
  const rows = [
    ["Wish", "Age", "Neighbourhood", "Item", "Price (INR)", "Status"],
    ...wishes.map((wish) => [
      wish.publicId,
      wish.age,
      wish.neighbourhood,
      wish.item,
      (wish.pricePaise / 100).toFixed(2),
      wish.state === "held" ? "committed" : wish.state,
    ]),
  ];
  return {
    companyName: block.companyName,
    csv: `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`,
  };
}
