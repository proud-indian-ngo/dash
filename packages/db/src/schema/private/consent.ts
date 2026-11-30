import {
  consentChannelValues,
  consentPurposeValues,
} from "@pi-dash/shared/consent";
import { boolean, index, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { user } from "../auth";
import { privateSchema } from "./party-private";

export const consentPurposeEnum = privateSchema.enum(
  "consent_purpose",
  consentPurposeValues
);

export const consentChannelEnum = privateSchema.enum(
  "consent_channel",
  consentChannelValues
);

/**
 * Proof of notice and consent (DPDP s.6(10)): one append-only row per answer.
 * A person's current answer for a purpose is their latest row; earlier rows
 * show when they gave or withdrew it and which notice they saw.
 */
export const consentRecord = privateSchema.table(
  "consent_record",
  {
    channel: consentChannelEnum("channel").notNull(),
    granted: boolean("granted").notNull(),
    id: uuid("id").primaryKey(),
    noticeVersion: text("notice_version").notNull(),
    purpose: consentPurposeEnum("purpose").notNull(),
    recordedAt: timestamp("recorded_at").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("consent_record_user_idx").on(t.userId, t.recordedAt)]
);
