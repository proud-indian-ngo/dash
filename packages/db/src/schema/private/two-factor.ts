import {
  boolean,
  integer,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { user } from "../auth";
import { privateSchema } from "./party-private";

/**
 * Better Auth's `twoFactor` plugin: a person's authenticator-app secret and
 * backup codes, both encrypted with `BETTER_AUTH_SECRET`. Keep the columns in
 * step with the installed version's plugin schema. Server only.
 */
export const twoFactor = privateSchema.table(
  "two_factor",
  {
    backupCodes: text("backup_codes").notNull(),
    failedVerificationCount: integer("failed_verification_count").default(0),
    id: text("id").primaryKey(),
    lockedUntil: timestamp("locked_until"),
    secret: text("secret").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true),
  },
  (table) => [uniqueIndex("two_factor_user_id_uidx").on(table.userId)]
);
