import { createHmac } from "node:crypto";

import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import {
  issueReceiptsIn,
  loadReceiptDeliveryTarget,
} from "@pi-dash/db/queries/contribution-receipts";
import { applyRetention } from "@pi-dash/db/queries/retention";
import { appConfig } from "@pi-dash/db/schema/app-config";
import { user } from "@pi-dash/db/schema/auth";
import { contribution, contributionRefund } from "@pi-dash/db/schema/income";
import { party } from "@pi-dash/db/schema/party";
import { role, rolePermission } from "@pi-dash/db/schema/permission";
import {
  giftAttention,
  giftBasket,
  giftBasketWish,
  giftCampaign,
  giftFundraiser,
  giftItem,
  giftWish,
  giftWishChild,
} from "@pi-dash/db/schema/private/gift-a-smile";
import { importRow } from "@pi-dash/db/schema/private/imports";
import { partyPrivate } from "@pi-dash/db/schema/private/party-private";
import { contributionReceiptSnapshot } from "@pi-dash/db/schema/private/receipts";
import { ensureCurrentConsent } from "@pi-dash/db/seed-consent";
import { deliverContributionReceipt } from "@pi-dash/jobs/handlers/deliver-contribution-receipt";
import { and, eq, sql } from "drizzle-orm";

/**
 * Database steps for the Gift a Smile specs, run as a script because the
 * database client needs Bun: `bun run gift-a-smile.ts <action>`. A spec holds
 * `lockGiftCampaign` while it uses them.
 */

async function reset() {
  // Children cascade with their Wishes, Items with their Campaign, and a
  // Basket's Wishes with the Basket.
  await db.delete(giftAttention);
  await db.update(giftWish).set({ basketId: null });
  await db.delete(giftBasket);
  await db.delete(giftWish);
  await db.delete(giftItem);
  await db.delete(giftCampaign);
}

const DAY = 24 * 60 * 60 * 1000;
const CAMPAIGN_ID = "019f0000-0030-7000-8000-000000000001";

/** One Wish per state the public API tells apart, plus a withdrawn one. */
const PUBLIC_WISHES = [
  { publicId: "e2eavail", state: "available" },
  { publicId: "e2eheld2", state: "held" },
  { publicId: "e2efund2", state: "funded" },
  { publicId: "e2ecovr2", state: "covered" },
  { publicId: "e2egone2", state: "available", withdrawn: true },
] as const;

/**
 * An open Campaign for the public API spec. Every child is synthetic and
 * carries a marker the spec looks for in the responses.
 */
async function seedPublic(status: "draft" | "open") {
  await reset();
  const now = new Date();
  await db.insert(giftCampaign).values({
    closesAt: new Date(now.getTime() + 20 * DAY),
    createdAt: now,
    handoverDates: ["2099-03-01"],
    id: CAMPAIGN_ID,
    opensAt: new Date(now.getTime() - DAY),
    slug: "e2e-public",
    status,
    title: "Gift a Smile public E2E",
    updatedAt: now,
  });
  const wishes = PUBLIC_WISHES.map((wish, index) => ({
    id: `019f0000-0030-7000-8000-00000000010${index}`,
    ...wish,
  }));
  await db.insert(giftWish).values(
    wishes.map((wish) => ({
      age: 9,
      campaignId: CAMPAIGN_ID,
      createdAt: now,
      id: wish.id,
      item: "School bag",
      neighbourhood: "Bellandur, Bengaluru",
      pricePaise: 85_000,
      publicId: wish.publicId,
      state: wish.state,
      updatedAt: now,
      withdrawnAt: "withdrawn" in wish ? now : null,
    }))
  );
  await db.insert(giftWishChild).values(
    wishes.map((wish, index) => ({
      centre: "Secretcentre E2E",
      className: "4",
      firstName: `Secretchild${index}`,
      fullName: `Secretchild${index} Synthetic`,
      gender: "Girl",
      wishId: wish.id,
    }))
  );
}

/** An open Campaign with four Available Wishes, for the checkout spec. */
async function seedCheckout() {
  await reset();
  const now = new Date();
  await db.insert(giftCampaign).values({
    closesAt: new Date(now.getTime() + 20 * DAY),
    createdAt: now,
    handoverDates: ["2099-03-01"],
    id: CAMPAIGN_ID,
    opensAt: new Date(now.getTime() - DAY),
    slug: "e2e-checkout",
    status: "open",
    title: "Gift a Smile checkout E2E",
    updatedAt: now,
  });
  await db.insert(giftItem).values({
    campaignId: CAMPAIGN_ID,
    id: "019f0000-0030-7000-8000-000000000101",
    name: "School bag",
    pricePaise: 85_000,
  });
  const ids = [1, 2, 3, 4].map(
    (n) => `019f0000-0030-7000-8000-00000000020${n}`
  );
  await db.insert(giftWish).values(
    ids.map((id, index) => ({
      age: 8 + index,
      campaignId: CAMPAIGN_ID,
      createdAt: now,
      id,
      item: "School bag",
      neighbourhood: "Bellandur, Bengaluru",
      pricePaise: 85_000,
      publicId: `e2ewish${index + 2}`,
      updatedAt: now,
    }))
  );
  await db.insert(giftWishChild).values(
    ids.map((wishId, index) => ({
      centre: "Secretcentre E2E",
      className: "4",
      firstName: `Checkoutchild${index}`,
      fullName: `Checkoutchild${index} Synthetic`,
      gender: "Boy",
      wishId,
    }))
  );
}

/**
 * An open Campaign with four Available Wishes across two Neighbourhoods, for
 * the fulfilment spec: two the spec pays for, two left to be Covered.
 */
async function seedFulfilment() {
  await reset();
  const now = new Date();
  await db.insert(giftCampaign).values({
    closesAt: new Date(now.getTime() + 20 * DAY),
    createdAt: now,
    handoverDates: ["2099-03-01"],
    id: CAMPAIGN_ID,
    opensAt: new Date(now.getTime() - DAY),
    slug: "e2e-fulfilment",
    status: "open",
    title: "Gift a Smile fulfilment E2E",
    updatedAt: now,
  });
  const wishes = [
    { item: "School bag", neighbourhood: "Bellandur, Bengaluru" },
    { item: "School bag", neighbourhood: "Bellandur, Bengaluru" },
    { item: "Cricket bat", neighbourhood: "Bellandur, Bengaluru" },
    { item: "School bag", neighbourhood: "Whitefield, Bengaluru" },
  ].map((wish, index) => ({
    ...wish,
    id: `019f0000-0030-7000-8000-00000000030${index + 1}`,
  }));
  await db.insert(giftWish).values(
    wishes.map((wish, index) => ({
      ...wish,
      age: 8 + index,
      campaignId: CAMPAIGN_ID,
      createdAt: now,
      pricePaise: 85_000,
      publicId: `e2eful0${index + 1}`,
      updatedAt: now,
    }))
  );
  await db.insert(giftWishChild).values(
    wishes.map((wish, index) => ({
      centre: "Secretcentre E2E",
      className: "4",
      firstName: `Giftchild${index + 1}`,
      fullName: `Giftchild${index + 1} Synthetic`,
      gender: "Girl",
      wishId: wish.id,
    }))
  );
}

/** Ends every open Hold now, as twenty minutes would. */
async function lapseHolds() {
  await db
    .update(giftBasket)
    .set({ holdExpiresAt: new Date(Date.now() - 60_000) })
    .where(eq(giftBasket.status, "open"));
}

/** Moves the closing time into the past. */
async function closeCampaign() {
  await db
    .update(giftCampaign)
    .set({ closesAt: new Date(Date.now() - 60_000) });
}

/**
 * A Fundraiser's slug and management token, by organiser email. The token
 * reaches a real organiser only by email, so a spec derives it the way
 * `fundraiserToken` does.
 */
async function fundraiserFor(email: string) {
  const [row] = await db
    .select({ id: giftFundraiser.id, slug: giftFundraiser.slug })
    .from(giftFundraiser)
    .where(eq(giftFundraiser.organiserEmail, email));
  if (!row) {
    return null;
  }
  return {
    slug: row.slug,
    token: createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "")
      .update(`gift-fundraiser:${row.id}`)
      .digest("base64url"),
  };
}

/** What the donation path staged for a payment: only the keys a spec checks. */
async function stagedPayment(paymentId: string) {
  const [row] = await db
    .select({
      basket: sql<string | null>`${importRow.raw}->>'gift.basket'`,
      email: sql<string | null>`${importRow.raw}->>'email'`,
      name: sql<string | null>`${importRow.raw}->>'notes.name'`,
      notice: sql<string | null>`${importRow.raw}->>'gift.notice_version'`,
      pan: sql<string | null>`${importRow.raw}->>'notes.pan'`,
      pincode: sql<string | null>`${importRow.raw}->>'notes.pincode'`,
    })
    .from(importRow)
    .where(eq(importRow.externalId, paymentId));
  return row ?? null;
}

/**
 * What a paid Basket became in the books: the contribution, the donor it is
 * under, whether the donor's record holds the PAN, and whether the Basket
 * still keeps its own copy of the tax details.
 */
async function donation(paymentId: string) {
  const rows = await db
    .select({
      amountPaise: contribution.amountPaise,
      donor: party.displayName,
      panLast4: partyPrivate.idNumberLast4,
    })
    .from(contribution)
    .innerJoin(party, eq(party.id, contribution.partyId))
    .leftJoin(partyPrivate, eq(partyPrivate.partyId, party.id))
    .where(eq(contribution.reference, paymentId));
  const [basket] = await db
    .select({ addressLine1: giftBasket.addressLine1, pan: giftBasket.pan })
    .from(giftBasket)
    .where(eq(giftBasket.paymentId, paymentId));
  return {
    basketKeepsTaxDetails: Boolean(basket?.pan || basket?.addressLine1),
    contributions: rows,
  };
}

/** What the donor message job did for a payment's Basket, as its output records. */
async function donorMessages(paymentId: string) {
  const rows = await db.execute<{ outcomes: string[] | null }>(
    sql`select j.output->'result'->'outcomes' as outcomes
        from pgboss.job j
        join private.gift_basket b on b.id::text = j.data->>'basketId'
        where j.name = 'gift-a-smile-donor-message'
          and j.state = 'completed'
          and b.payment_id = ${paymentId}`
  );
  return [...rows].flatMap((row) => row.outcomes ?? []);
}

const COORDINATOR_ROLE = "e2e_gift_coordinator";
const COORDINATOR = {
  email: "e2e-gift-coordinator@pi-dash.test",
  password: "E2E-gift-coordinator-1",
};

/**
 * A coordinator as the dashboard means one: a role of its own holding only
 * `gift_a_smile.manage`, so it reaches the screens but not refunds.
 */
async function coordinator() {
  await db
    .insert(role)
    .values({
      id: COORDINATOR_ROLE,
      isSystem: false,
      name: "E2E Gift a Smile coordinator",
      requiresTwoFactor: false,
    })
    .onConflictDoNothing();
  await db
    .insert(rolePermission)
    .values({ permissionId: "gift_a_smile.manage", roleId: COORDINATOR_ROLE })
    .onConflictDoNothing();
  await db.delete(user).where(eq(user.email, COORDINATOR.email));
  const created = await auth.api.createUser({
    body: { ...COORDINATOR, name: "E2E Gift Coordinator" },
  });
  await db
    .update(user)
    .set({ emailVerified: true, role: COORDINATOR_ROLE })
    .where(eq(user.id, created.user.id));
  await ensureCurrentConsent(created.user.id);
  return COORDINATOR;
}

class RolledBack extends Error {}

/**
 * The receipt a paid Basket gets: the automatic issue the import queued (as
 * the system, with no actor), and what the existing issue step does with
 * the gift. The issue runs in a transaction that also enters an 80G
 * registration, and is rolled back, so the receipts spec, which enters the
 * registration itself, sees nothing.
 */
async function basketReceipt(paymentId: string) {
  const [gift] = await db
    .select({
      amountPaise: contribution.amountPaise,
      dashboardOrder: contribution.dashboardOrder,
      id: contribution.id,
    })
    .from(contribution)
    .where(eq(contribution.reference, paymentId));
  if (!gift) {
    return null;
  }
  const jobs = await db.execute<{ actorId: string | null }>(
    sql`select data->>'actorId' as "actorId" from pgboss.job
        where name = 'issue-contribution-receipt'
          and data->>'contributionId' = ${gift.id}`
  );
  let issued: { eightyG: boolean; skipped: string | null } | null = null;
  let delivery: { afterRefund: string; refundedBefore: boolean } | null = null;
  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(appConfig)
        .values({
          key: "donations_return_registration",
          updatedAt: new Date(),
          value: JSON.stringify({
            sectionCode: "Section 80G",
            urn: "AAATE0000EE20260",
            urnIssuedOn: "2026-04-01",
          }),
        })
        .onConflictDoNothing();
      const result = await issueReceiptsIn(tx, {
        actorId: null,
        contributionIds: [gift.id],
      });
      const receipt = result.issued[0];
      const [snapshot] = receipt
        ? await tx
            .select({ id: contributionReceiptSnapshot.idNumberEncrypted })
            .from(contributionReceiptSnapshot)
            .where(eq(contributionReceiptSnapshot.receiptId, receipt.id))
        : [];
      issued = {
        eightyG: Boolean(snapshot?.id),
        skipped: result.skipped[0]?.reason ?? null,
      };
      if (receipt) {
        // A full refund recorded before the cooling-off hour ends stops the
        // automatic send; nothing may reach the email or WhatsApp channel.
        const refundedBefore =
          (await loadReceiptDeliveryTarget(receipt.id, tx))?.refunded ?? true;
        await tx.insert(contributionRefund).values({
          amountPaise: gift.amountPaise,
          contributionId: gift.id,
          createdAt: new Date(),
          id: crypto.randomUUID(),
          reference: "rfnd_e2e_full",
          refundAfterReceipt: true,
          refundedOn: new Date().toISOString().slice(0, 10),
          source: "razorpay",
        });
        const unused = () => {
          throw new Error("A refunded gift's receipt must not be sent");
        };
        const { outcome } = await deliverContributionReceipt(
          { receiptId: receipt.id },
          {
            email: new Proxy({}, { get: unused }) as never,
            loadTarget: (id) => loadReceiptDeliveryTarget(id, tx),
            whatsapp: new Proxy({}, { get: unused }) as never,
          }
        );
        delivery = { afterRefund: outcome, refundedBefore };
      }
      throw new RolledBack();
    });
  } catch (error) {
    if (!(error instanceof RolledBack)) {
      throw error;
    }
  }
  return {
    dashboardOrder: gift.dashboardOrder,
    delivery,
    issue: issued,
    queued: [...jobs].map((job) => ({ actorId: job.actorId })),
  };
}

/** A new price for the Item, as the Items screen saves it: Available Wishes follow. */
async function itemPrice(pricePaise: number) {
  await db.update(giftItem).set({ pricePaise });
  await db
    .update(giftWish)
    .set({ pricePaise })
    .where(and(eq(giftWish.state, "available")));
}

/** The link a donor's confirmation carries for saying no to the handover note. */
function handoverNoteLink(basketId: string) {
  const token = createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "")
    .update(`gift-handover-note:${basketId}`)
    .digest("hex");
  return `/api/gift-a-smile/handover-note?b=${basketId}&t=${token}`;
}

/** Whether the handover note was ever queued for a Basket. */
async function handoverNoteQueued(basketId: string) {
  const [row] = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from pgboss.job
        where name = 'gift-a-smile-delivery-note'
          and data->>'basketId' = ${basketId}`
  );
  return Number(row?.n ?? 0) > 0;
}

/** True once no automatic refund job is queued, retrying or running. */
async function refundJobsSettled() {
  const [row] = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from pgboss.job
        where name = 'gift-a-smile-refund'
          and state in ('created', 'retry', 'active')`
  );
  return Number(row?.n ?? 0) === 0;
}

/**
 * Runs the retention job with the last handover day today, then 91 days
 * back, and counts what the Campaign still holds each time.
 */
async function giftRetention() {
  const held = async () => {
    const [baskets] = await db
      .select({
        contact: sql<number>`count(*) filter (where ${giftBasket.donorEmail} is not null or ${giftBasket.donorPhone} is not null or ${giftBasket.message} is not null or ${giftBasket.signOffText} is not null)::int`,
        paid: sql<number>`count(${giftBasket.paymentId})::int`,
      })
      .from(giftBasket)
      .where(eq(giftBasket.campaignId, CAMPAIGN_ID));
    const [cards] = await db
      .select({
        words: sql<number>`count(*) filter (where ${giftBasketWish.messageText} is not null or ${giftBasketWish.cardText} is not null)::int`,
      })
      .from(giftBasketWish)
      .innerJoin(giftBasket, eq(giftBasket.id, giftBasketWish.basketId))
      .where(eq(giftBasket.campaignId, CAMPAIGN_ID));
    const [wishes] = await db
      .select({
        children: sql<number>`count(${giftWishChild.wishId})::int`,
        wishes: sql<number>`count(*)::int`,
      })
      .from(giftWish)
      .leftJoin(giftWishChild, eq(giftWishChild.wishId, giftWish.id))
      .where(eq(giftWish.campaignId, CAMPAIGN_ID));
    return { ...baskets, ...cards, ...wishes };
  };
  const setLastHandover = async (daysAgo: number) => {
    const day = new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10);
    await db
      .update(giftCampaign)
      .set({ handoverDates: [day] })
      .where(eq(giftCampaign.id, CAMPAIGN_ID));
  };
  await setLastHandover(0);
  await applyRetention();
  const kept = await held();
  await setLastHandover(91);
  const run = await applyRetention();
  return { kept, pruned: await held(), run };
}

if (import.meta.main) {
  const [action, argument = ""] = process.argv.slice(2);
  let output: unknown = {};
  if (action === "reset") {
    await reset();
  } else if (action === "checkout") {
    await seedCheckout();
  } else if (action === "fulfilment") {
    await seedFulfilment();
  } else if (action === "lapse-holds") {
    await lapseHolds();
  } else if (action === "close") {
    await closeCampaign();
  } else if (action === "refund-jobs-settled") {
    output = await refundJobsSettled();
  } else if (action === "handover-note-queued") {
    output = await handoverNoteQueued(argument);
  } else if (action === "handover-note-link") {
    output = handoverNoteLink(argument);
  } else if (action === "coordinator") {
    output = await coordinator();
  } else if (action === "donor-messages") {
    output = await donorMessages(argument);
  } else if (action === "retention") {
    output = await giftRetention();
  } else if (action === "receipt") {
    output = await basketReceipt(argument);
  } else if (action === "donation") {
    output = await donation(argument);
  } else if (action === "item-price") {
    await itemPrice(Number(argument));
  } else if (action === "fundraiser") {
    output = await fundraiserFor(argument);
  } else if (action === "staged-payment") {
    output = await stagedPayment(argument);
  } else if (action === "public-draft") {
    await seedPublic("draft");
  } else if (action === "public-open") {
    await seedPublic("open");
  } else {
    throw new Error(`Unknown action ${action}`);
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
  process.exit(0);
}
