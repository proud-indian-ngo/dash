import { db } from "@pi-dash/db";
import {
  giftCampaign,
  giftItem,
  giftWish,
  giftWishChild,
} from "@pi-dash/db/schema/private/gift-a-smile";

/**
 * Database steps for the Gift a Smile specs, run as a script because the
 * database client needs Bun: `bun run gift-a-smile.ts <action>`. A spec holds
 * `lockGiftCampaign` while it uses them.
 */

async function reset() {
  // Children cascade with their Wishes, Items with their Campaign.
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

if (import.meta.main) {
  const [action] = process.argv.slice(2);
  if (action === "reset") {
    await reset();
  } else if (action === "public-draft") {
    await seedPublic("draft");
  } else if (action === "public-open") {
    await seedPublic("open");
  } else {
    throw new Error(`Unknown action ${action}`);
  }
  process.stdout.write("{}\n");
  process.exit(0);
}
