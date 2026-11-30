import { text, timestamp } from "drizzle-orm/pg-core";

import { user } from "../auth";
import { privateSchema } from "./party-private";

/**
 * When someone last signed in, and when we last warned them their account
 * would be deleted for inactivity. Sessions, which also show sign-ins, are
 * pruned after 13 months, so they can't tell 3 years of inactivity.
 */
export const accountActivity = privateSchema.table("account_activity", {
  inactivityWarnedAt: timestamp("inactivity_warned_at"),
  lastSignInAt: timestamp("last_sign_in_at").notNull(),
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
});
