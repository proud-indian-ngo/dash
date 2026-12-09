import {
  giftCampaignStatusValues,
  wishStateValues,
} from "@pi-dash/shared/gift-a-smile";
import { sql } from "drizzle-orm";
import {
  bigint,
  date,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "../auth";
import { privateSchema } from "./party-private";

/**
 * The Gift a Smile wishlist. Every table lives in the Postgres schema
 * `private`, outside zero-cache's publication: the dashboard reads them
 * through server functions guarded by `gift_a_smile.manage`, and the website
 * through `/api/gift-a-smile`, which selects public columns only. A child's
 * identity sits in its own table, which the public API never joins.
 * See docs/architecture/gift-a-smile.md.
 */

export const giftCampaignStatusEnum = privateSchema.enum(
  "gift_campaign_status",
  giftCampaignStatusValues
);
export const giftWishStateEnum = privateSchema.enum(
  "gift_wish_state",
  wishStateValues
);

/** One season of Gift a Smile. */
export const giftCampaign = privateSchema.table(
  "gift_campaign",
  {
    closesAt: timestamp("closes_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    handoverDates: date("handover_dates")
      .array()
      .default(sql`'{}'::date[]`)
      .notNull(),
    id: uuid("id").primaryKey(),
    opensAt: timestamp("opens_at").notNull(),
    /** The season's name in public addresses and the feed, for example "2027". */
    slug: text("slug").notNull(),
    status: giftCampaignStatusEnum("status").default("draft").notNull(),
    title: text("title").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [uniqueIndex("gift_campaign_slug_uidx").on(t.slug)]
);

/** The small set of gifts children chose from, each with its all-in price. */
export const giftItem = privateSchema.table(
  "gift_item",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => giftCampaign.id, { onDelete: "cascade" }),
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    pricePaise: bigint("price_paise", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("gift_item_campaign_name_uidx").on(
      t.campaignId,
      sql`lower(${t.name})`
    ),
  ]
);

/** One child's wished-for gift: the facts the public may see, and its state. */
export const giftWish = privateSchema.table(
  "gift_wish",
  {
    age: integer("age").notNull(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => giftCampaign.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").notNull(),
    id: uuid("id").primaryKey(),
    /** The Item name, copied so the Wish reads alone; renaming the Item rewrites it. */
    item: text("item").notNull(),
    neighbourhood: text("neighbourhood").notNull(),
    pricePaise: bigint("price_paise", { mode: "number" }).notNull(),
    /** The only id that leaves the dashboard. */
    publicId: text("public_id").notNull(),
    state: giftWishStateEnum("state").default("available").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    /** Set when a coordinator takes the Wish off the list; the row stays. */
    withdrawnAt: timestamp("withdrawn_at"),
  },
  (t) => [
    uniqueIndex("gift_wish_public_id_uidx").on(t.publicId),
    index("gift_wish_campaign_state_idx").on(t.campaignId, t.state),
  ]
);

/** Who the child is. Never leaves the dashboard. */
export const giftWishChild = privateSchema.table("gift_wish_child", {
  centre: text("centre").notNull(),
  className: text("class_name").notNull(),
  firstName: text("first_name").notNull(),
  fullName: text("full_name").notNull(),
  gender: text("gender").notNull(),
  wishId: uuid("wish_id")
    .primaryKey()
    .references(() => giftWish.id, { onDelete: "cascade" }),
});
