import { readFile } from "node:fs/promises";
import path from "node:path";

import { db } from "@pi-dash/db";
import { party, partyRole } from "@pi-dash/db/schema/party";
import { collectionEvent } from "@pi-dash/db/schema/private/imports";
import { eq, sql } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

/**
 * Steps for specs about donor collection records (DPDP): the events a donor
 * has, and a donor saved the way the form did before it recorded one, then
 * the backfill migration run over it.
 */

const BACKFILL = path.resolve(
  import.meta.dirname,
  "../../db/src/migrations/0206_donor_collection_backfill.sql"
);

async function events(displayName: string) {
  const [found] = await db
    .select({ id: party.id })
    .from(party)
    .where(eq(party.displayName, displayName));
  if (!found) {
    throw new Error(`No party ${displayName}`);
  }
  return await db
    .select({
      channel: collectionEvent.channel,
      createdBy: collectionEvent.createdBy,
      evidenceNote: collectionEvent.evidenceNote,
      importBatchId: collectionEvent.importBatchId,
      noticeVersion: collectionEvent.noticeVersion,
      processingBasis: collectionEvent.processingBasis,
      purpose: collectionEvent.purpose,
    })
    .from(collectionEvent)
    .where(eq(collectionEvent.partyId, found.id));
}

async function legacyThenBackfill(displayName: string) {
  const id = uuidv7();
  const createdAt = new Date("2025-06-01T00:00:00Z");
  await db.insert(party).values({
    createdAt,
    displayName,
    id,
    kind: "person",
    updatedAt: createdAt,
  });
  await db.insert(partyRole).values({
    active: true,
    id: uuidv7(),
    partyId: id,
    role: "donor",
    since: createdAt,
  });
  const before = await events(displayName);
  // Run twice: a second run must not add another record.
  const backfill = await readFile(BACKFILL, "utf8");
  await db.execute(sql.raw(backfill));
  await db.execute(sql.raw(backfill));
  const [after] = await db
    .select({ occurredAt: collectionEvent.occurredAt })
    .from(collectionEvent)
    .where(eq(collectionEvent.partyId, id));
  return {
    after: await events(displayName),
    before: before.length,
    occurredAt: after?.occurredAt.toISOString() ?? null,
  };
}

const [action, argument] = process.argv.slice(2);
if (!argument) {
  throw new Error("A donor name is required");
}
let result: unknown;
if (action === "events") {
  result = await events(argument);
} else if (action === "legacy-then-backfill") {
  result = await legacyThenBackfill(argument);
} else {
  throw new Error(`Unsupported donor collection action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exit(0);
