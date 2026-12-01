import { text, timestamp, uuid } from "drizzle-orm/pg-core";

import { privateSchema } from "./party-private";

/**
 * Objects in the R2 backup bucket that the `backup-r2` job found missing from
 * the app's bucket, with when it first noticed. The job deletes the backup
 * copy 30 days after `missing_since`, so a deleted or overwritten file can be
 * restored for a month but an erased person's files don't stay forever. The
 * row goes when the copy is deleted or the object comes back.
 */
export const r2BackupTombstone = privateSchema.table("r2_backup_tombstone", {
  id: uuid("id").primaryKey(),
  key: text("key").notNull().unique(),
  missingSince: timestamp("missing_since").notNull(),
});
