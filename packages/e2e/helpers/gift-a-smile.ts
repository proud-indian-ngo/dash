import { db } from "@pi-dash/db";
import {
  giftCampaign,
  giftItem,
  giftWish,
} from "@pi-dash/db/schema/private/gift-a-smile";

/**
 * Database steps for the Gift a Smile specs, run as a script because the
 * database client needs Bun: `bun run gift-a-smile.ts reset`. A spec holds
 * `lockGiftCampaign` while it uses them.
 */

async function reset() {
  // Children cascade with their Wishes, Items with their Campaign.
  await db.delete(giftWish);
  await db.delete(giftItem);
  await db.delete(giftCampaign);
}

if (import.meta.main) {
  const [action] = process.argv.slice(2);
  if (action !== "reset") {
    throw new Error(`Unknown action ${action}`);
  }
  await reset();
  process.stdout.write("{}\n");
  process.exit(0);
}
