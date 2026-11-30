import {
  dataRightsChannelValues,
  dataRightsKindValues,
  dataRightsStatusValues,
} from "@pi-dash/shared/data-rights";
import { index, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { user } from "../auth";
import { privateSchema } from "./party-private";

export const dataRightsKindEnum = privateSchema.enum(
  "data_rights_kind",
  dataRightsKindValues
);

export const dataRightsChannelEnum = privateSchema.enum(
  "data_rights_channel",
  dataRightsChannelValues
);

export const dataRightsStatusEnum = privateSchema.enum(
  "data_rights_status",
  dataRightsStatusValues
);

/**
 * The log of data-rights requests and how each was answered (DPDP s.11 to 14,
 * Rule 14). The requester's name and contact are copied in, so the entry
 * still says who asked after their account is scrubbed or gone.
 */
export const dataRightsRequest = privateSchema.table(
  "data_rights_request",
  {
    channel: dataRightsChannelEnum("channel").notNull(),
    closedAt: timestamp("closed_at"),
    closedBy: text("closed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    details: text("details"),
    id: uuid("id").primaryKey(),
    kind: dataRightsKindEnum("kind").notNull(),
    outcome: text("outcome"),
    receivedAt: timestamp("received_at").notNull(),
    requesterContact: text("requester_contact").notNull(),
    requesterName: text("requester_name").notNull(),
    status: dataRightsStatusEnum("status").notNull(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("data_rights_request_received_idx").on(t.receivedAt),
    index("data_rights_request_user_idx").on(t.userId),
  ]
);
