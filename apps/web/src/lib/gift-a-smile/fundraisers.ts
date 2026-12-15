import { createHash, createHmac, randomBytes } from "node:crypto";

import { db } from "@pi-dash/db";
import {
  giftBasket,
  giftBasketWish,
  giftBlock,
  giftCampaign,
  giftFundraiser,
  giftWish,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { env } from "@pi-dash/env/server";
import { enqueue, inTransaction } from "@pi-dash/jobs/enqueue";
import {
  buildFundraiserContributors,
  type FundraiserContributor,
  fundraiserSlugBase,
  GIFT_FUNDRAISER_GOAL_MAX,
  GIFT_FUNDRAISER_STORY_MAX,
  GIFT_FUNDRAISER_TITLE_MAX,
  type GiftFundraiserStatus,
  type ManagedFundraiser,
  type PublicFundraiser,
  publicCampaignStatus,
  publicFundraiserStatus,
} from "@pi-dash/shared/gift-a-smile";
import { hasSpreadsheetFormulaPrefix } from "@pi-dash/shared/spreadsheet";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
} from "drizzle-orm";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { uuidv7 } from "uuidv7";
import z from "zod";

import { HttpError } from "@/lib/http-error";

import { giftLogoUrl } from "./images";

/**
 * Server-only. Fundraisers: donor-made pages that count Wishes funded
 * through them. Rules: docs/architecture/gift-a-smile-fundraisers.md.
 */

const DEFAULT_WEBSITE_ORIGIN = "https://proudindian.ngo";
const site = () => new URL(env.WEBSITE_ORIGIN ?? DEFAULT_WEBSITE_ORIGIN).origin;

/**
 * The organiser's management token. Derived from the Fundraiser's id and a
 * server secret, so the email job can build the link without the token ever
 * being stored; the row keeps only its hash.
 */
export function fundraiserToken(fundraiserId: string): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(`gift-fundraiser:${fundraiserId}`)
    .digest("base64url");
}
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** The token goes in the fragment, so it reaches no server log on the website. */
export const fundraiserManageUrl = (fundraiserId: string) =>
  `${site()}/gift-a-smile/fundraise/manage/#t=${fundraiserToken(fundraiserId)}`;
export const fundraiserPublicUrl = (slug: string) =>
  `${site()}/gift-a-smile/f/${slug}/`;

const noFormula = (value: string) => !hasSpreadsheetFormulaPrefix(value);
const FORMULA_MESSAGE = "Cannot begin with =, +, - or @";
const title = z
  .string()
  .trim()
  .min(1)
  .max(GIFT_FUNDRAISER_TITLE_MAX)
  .refine(noFormula, FORMULA_MESSAGE);
const story = z
  .string()
  .trim()
  .min(1)
  .max(GIFT_FUNDRAISER_STORY_MAX)
  .refine(noFormula, FORMULA_MESSAGE);

export const fundraiserInputSchema = z.object({
  email: z.email().max(254),
  goal: z.number().int().min(1).max(GIFT_FUNDRAISER_GOAL_MAX),
  name: z.string().trim().min(1).max(160).refine(noFormula, FORMULA_MESSAGE),
  phone: z
    .string()
    .trim()
    .refine(
      (value) => parsePhoneNumberFromString(value, "IN")?.isValid() ?? false,
      "Enter a valid phone number"
    ),
  story,
  title,
  turnstileToken: z.string().min(1).max(4096),
});

export const fundraiserPatchSchema = z
  .object({
    close: z.literal(true).optional(),
    story: story.optional(),
    title: title.optional(),
  })
  .refine(
    (value) =>
      value.close || value.title !== undefined || value.story !== undefined,
    { message: "Nothing to change", path: ["body"] }
  );

/** Creates an unconfirmed Fundraiser and queues the management link. */
export async function createFundraiser(
  input: z.infer<typeof fundraiserInputSchema>,
  now: Date = new Date()
): Promise<"closed" | "created"> {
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
    return "closed";
  }
  const id = uuidv7();
  await db.transaction(async (tx) => {
    await tx.insert(giftFundraiser).values({
      campaignId: campaign.id,
      createdAt: now,
      goalWishes: input.goal,
      id,
      organiserEmail: input.email.toLowerCase(),
      organiserName: input.name,
      organiserPhone:
        parsePhoneNumberFromString(input.phone, "IN")?.number ?? input.phone,
      // The random tail keeps slugs unique and unguessable from the title.
      slug: `${fundraiserSlugBase(input.title)}-${randomBytes(3).toString("hex")}`,
      story: input.story,
      title: input.title,
      tokenHash: hashToken(fundraiserToken(id)),
      updatedAt: now,
    });
    await enqueue(
      "gift-a-smile-fundraiser-email",
      { fundraiserId: id, kind: "link" },
      { db: inTransaction(tx), singletonKey: `${id}:link` }
    );
  });
  return "created";
}

type Row = typeof giftFundraiser.$inferSelect;

/** Contributors and the count of Wishes still funded through a Fundraiser. */
async function progress(
  row: Pick<Row, "campaignId" | "slug">
): Promise<{ contributors: FundraiserContributor[]; funded: number }> {
  const baskets = await db
    .select({
      donorName: giftBasket.donorName,
      showAs: giftBasket.fundraiserShowAs,
      wishes: count(giftBasketWish.wishId),
    })
    .from(giftBasket)
    .innerJoin(
      giftBasketWish,
      and(
        eq(giftBasketWish.basketId, giftBasket.id),
        eq(giftBasketWish.result, "funded")
      )
    )
    .where(
      and(
        eq(giftBasket.campaignId, row.campaignId),
        eq(giftBasket.fundraiserSlug, row.slug),
        isNotNull(giftBasket.paymentId)
      )
    )
    .groupBy(giftBasket.id);
  const contributors = buildFundraiserContributors(
    baskets.map((basket) => ({
      ...basket,
      showAs: basket.showAs === "first_name" ? "first_name" : "friend",
    }))
  );
  return {
    contributors,
    funded: contributors.reduce((sum, entry) => sum + entry.wishes, 0),
  };
}

/** `GET fundraisers/:slug`: null until a coordinator has approved it. */
export async function publicFundraiser(
  slug: string
): Promise<PublicFundraiser | null> {
  const [row] = await db
    .select()
    .from(giftFundraiser)
    .where(eq(giftFundraiser.slug, slug));
  const status = row ? publicFundraiserStatus(row.status) : null;
  if (!(row && status)) {
    return null;
  }
  // A company's Fundraiser also counts the Wishes its Block has paid for.
  const [block] = await db
    .select({
      id: giftBlock.id,
      logoKey: giftBlock.logoKey,
      name: giftBlock.companyName,
      wishes: count(giftWish.id),
    })
    .from(giftBlock)
    .leftJoin(
      giftWish,
      and(eq(giftWish.blockId, giftBlock.id), ne(giftWish.state, "held"))
    )
    .where(
      and(eq(giftBlock.fundraiserId, row.id), isNull(giftBlock.cancelledAt))
    )
    .groupBy(giftBlock.id)
    .limit(1);
  const donors = await progress(row);
  return {
    company: block
      ? {
          logoUrl: block.logoKey ? giftLogoUrl(block.id, block.logoKey) : null,
          name: block.name,
        }
      : null,
    contributors:
      block && block.wishes > 0
        ? [{ name: block.name, wishes: block.wishes }, ...donors.contributors]
        : donors.contributors,
    funded: donors.funded + (block?.wishes ?? 0),
    goal: row.goalWishes,
    slug: row.slug,
    status,
    story: row.story,
    title: row.title,
  };
}

async function managedView(row: Row): Promise<ManagedFundraiser> {
  return {
    ...(await progress(row)),
    goal: row.goalWishes,
    pendingEdit:
      row.pendingTitle === null && row.pendingStory === null
        ? null
        : {
            story: row.pendingStory ?? row.story,
            title: row.pendingTitle ?? row.title,
          },
    slug: row.slug,
    status: row.status,
    story: row.story,
    title: row.title,
  };
}

const byToken = (token: string) =>
  eq(giftFundraiser.tokenHash, hashToken(token));

/**
 * `GET fundraisers/manage/:token`. Opening the emailed link is the proof of
 * the address, so the first read moves the Fundraiser to the approval queue.
 */
export async function managedFundraiser(
  token: string,
  now: Date = new Date()
): Promise<ManagedFundraiser | null> {
  await db
    .update(giftFundraiser)
    .set({ emailConfirmedAt: now, status: "pending", updatedAt: now })
    .where(and(byToken(token), eq(giftFundraiser.status, "unconfirmed")));
  const [row] = await db.select().from(giftFundraiser).where(byToken(token));
  return row ? await managedView(row) : null;
}

/**
 * `PATCH fundraisers/manage/:token`. Before approval an edit changes the
 * page itself, since a coordinator has yet to read it. On a live page it
 * waits as a pending edit. Close is final, and deletes a page that was never
 * approved, since a closed page is public.
 */
export async function patchManagedFundraiser(
  token: string,
  patch: z.infer<typeof fundraiserPatchSchema>,
  now: Date = new Date()
): Promise<ManagedFundraiser | "closed" | null> {
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(giftFundraiser)
      .where(byToken(token))
      .for("update");
    if (!row) {
      return null;
    }
    if (row.status === "closed") {
      return "closed" as const;
    }
    if (patch.close && row.status !== "live") {
      await tx.delete(giftFundraiser).where(eq(giftFundraiser.id, row.id));
      return {
        ...row,
        pendingStory: null,
        pendingTitle: null,
        status: "closed" as const,
      };
    }
    if (patch.close) {
      await tx
        .update(giftFundraiser)
        .set({
          pendingStory: null,
          pendingTitle: null,
          status: "closed",
          updatedAt: now,
        })
        .where(eq(giftFundraiser.id, row.id));
      return "ok" as const;
    }
    const edit = { story: patch.story, title: patch.title };
    await tx
      .update(giftFundraiser)
      .set(
        row.status === "live"
          ? {
              pendingStory: edit.story ?? row.pendingStory,
              pendingTitle: edit.title ?? row.pendingTitle,
              updatedAt: now,
            }
          : {
              story: edit.story ?? row.story,
              title: edit.title ?? row.title,
              updatedAt: now,
            }
      )
      .where(eq(giftFundraiser.id, row.id));
    return "ok" as const;
  });
  if (outcome === null || outcome === "closed") {
    return outcome;
  }
  if (outcome !== "ok") {
    return await managedView(outcome);
  }
  const [row] = await db.select().from(giftFundraiser).where(byToken(token));
  return row ? await managedView(row) : null;
}

export interface GiftFundraiserRow {
  funded: number;
  goal: number;
  id: string;
  /** Null once deleted, 90 days after the handover. */
  organiserEmail: string | null;
  organiserName: string;
  organiserPhone: string | null;
  pendingEdit: { story: string; title: string } | null;
  slug: string;
  status: GiftFundraiserStatus;
  story: string;
  title: string;
  /** When the row last changed; an approval names it, so it approves what was read. */
  updatedAt: number;
}

/** Every Fundraiser of the Campaign, the ones waiting on a coordinator first. */
export async function listFundraisers(
  campaignId: string
): Promise<GiftFundraiserRow[]> {
  const rows = await db
    .select()
    .from(giftFundraiser)
    .where(eq(giftFundraiser.campaignId, campaignId))
    .orderBy(desc(giftFundraiser.createdAt));
  const views = await Promise.all(
    rows.map(async (row) => {
      const view = await managedView(row);
      return {
        funded: view.funded,
        goal: view.goal,
        id: row.id,
        organiserEmail: row.organiserEmail,
        organiserName: row.organiserName,
        organiserPhone: row.organiserPhone,
        pendingEdit: view.pendingEdit,
        slug: row.slug,
        status: row.status,
        story: row.story,
        title: row.title,
        updatedAt: row.updatedAt.getTime(),
      };
    })
  );
  const waiting = (row: GiftFundraiserRow) =>
    row.status === "pending" || row.pendingEdit !== null;
  return views.sort((a, b) => Number(waiting(b)) - Number(waiting(a)));
}

/** A coordinator has read the title and story: the page goes public. */
const CHANGED_SINCE_READ =
  "The organiser changed this since you read it. Read it again, then decide.";

/**
 * Makes a confirmed Fundraiser public. `readAt` is the row's `updatedAt` as
 * the coordinator's list showed it: an organiser's edit before approval
 * rewrites the page itself, so an approval of an older reading is refused.
 */
export async function approveFundraiser(
  id: string,
  readAt: number
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        status: giftFundraiser.status,
        updatedAt: giftFundraiser.updatedAt,
      })
      .from(giftFundraiser)
      .where(eq(giftFundraiser.id, id))
      .for("update");
    if (row?.status !== "pending") {
      throw new HttpError(
        409,
        "Only a Fundraiser whose organiser confirmed their email can be approved"
      );
    }
    if (row.updatedAt.getTime() !== readAt) {
      throw new HttpError(409, CHANGED_SINCE_READ);
    }
    await tx
      .update(giftFundraiser)
      .set({ status: "live", updatedAt: new Date() })
      .where(eq(giftFundraiser.id, id));
    await enqueue(
      "gift-a-smile-fundraiser-email",
      { fundraiserId: id, kind: "approved" },
      { db: inTransaction(tx), singletonKey: `${id}:approved` }
    );
  });
}

/** Applies or discards the organiser's edit to a live page. */
export async function decideFundraiserEdit(
  id: string,
  approve: boolean,
  readAt: number
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(giftFundraiser)
      .where(eq(giftFundraiser.id, id))
      .for("update");
    if (!row || (row.pendingTitle === null && row.pendingStory === null)) {
      throw new HttpError(409, "No edit is waiting");
    }
    // The organiser may have sent other words since: approve only what was read.
    if (approve && row.updatedAt.getTime() !== readAt) {
      throw new HttpError(409, CHANGED_SINCE_READ);
    }
    await tx
      .update(giftFundraiser)
      .set({
        pendingStory: null,
        pendingTitle: null,
        story: approve ? (row.pendingStory ?? row.story) : row.story,
        title: approve ? (row.pendingTitle ?? row.title) : row.title,
        updatedAt: new Date(),
      })
      .where(eq(giftFundraiser.id, id));
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Ends Fundraisers: one a coordinator closes, or all of a Campaign when its
 * wishlist closes. A closed page is public, so one never approved is deleted
 * instead; only pages that were live get the final count.
 */
export async function endFundraisers(
  tx: Tx,
  where: { campaignId: string } | { id: string }
): Promise<number> {
  const open = await tx
    .select({ id: giftFundraiser.id, status: giftFundraiser.status })
    .from(giftFundraiser)
    .where(
      and(
        "id" in where
          ? eq(giftFundraiser.id, where.id)
          : eq(giftFundraiser.campaignId, where.campaignId),
        inArray(giftFundraiser.status, ["unconfirmed", "pending", "live"])
      )
    )
    .for("update");
  if (open.length === 0) {
    return 0;
  }
  const live = open.filter((row) => row.status === "live");
  const unread = open.filter((row) => row.status !== "live");
  if (unread.length > 0) {
    await tx.delete(giftFundraiser).where(
      inArray(
        giftFundraiser.id,
        unread.map((row) => row.id)
      )
    );
  }
  if (live.length > 0) {
    await tx
      .update(giftFundraiser)
      .set({
        pendingStory: null,
        pendingTitle: null,
        status: "closed",
        updatedAt: new Date(),
      })
      .where(
        inArray(
          giftFundraiser.id,
          live.map((row) => row.id)
        )
      );
  }
  for (const row of live) {
    await enqueue(
      "gift-a-smile-fundraiser-email",
      { fundraiserId: row.id, kind: "closed" },
      { db: inTransaction(tx), singletonKey: `${row.id}:closed` }
    );
  }
  return open.length;
}

export async function closeFundraiser(id: string): Promise<void> {
  const closed = await db.transaction(
    async (tx) => await endFundraisers(tx, { id })
  );
  if (closed === 0) {
    throw new HttpError(409, "This Fundraiser is already closed");
  }
}

/** What an organiser's email needs: the address, the page and its count. */
export async function fundraiserForEmail(id: string) {
  const [row] = await db
    .select()
    .from(giftFundraiser)
    .where(eq(giftFundraiser.id, id));
  if (!row) {
    return null;
  }
  return {
    email: row.organiserEmail,
    funded: (await progress(row)).funded,
    id: row.id,
    name: row.organiserName,
    slug: row.slug,
    title: row.title,
  };
}
