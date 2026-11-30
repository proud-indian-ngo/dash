import { text, timestamp } from "drizzle-orm/pg-core";

import { user } from "../auth";
import { privateSchema } from "./party-private";

/**
 * The person someone names to use their data rights if they die or can't
 * act for themselves (DPDP s.14, Rule 14(4)). One each. When the nominee
 * acts, we ask them for a death certificate or medical evidence.
 */
export const nominee = privateSchema.table("nominee", {
  contact: text("contact").notNull(),
  name: text("name").notNull(),
  relationship: text("relationship").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
});
