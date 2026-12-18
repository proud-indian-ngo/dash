import {
  giftAttentionKindValues,
  giftAttentionResolutionValues,
  giftBasketStatusValues,
  giftBasketWishResultValues,
  giftBlockKindValues,
  giftCampaignStatusValues,
  giftFundraiserStatusValues,
  giftMessageStatusValues,
  giftSignOffKindValues,
  wishStateValues,
} from "@pi-dash/shared/gift-a-smile";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "../auth";
import { programme } from "../finance-dimensions";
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
    /** Set when the delivery note went to donors; it goes once. */
    deliveryNoteSentAt: timestamp("delivery_note_sent_at"),
    handoverDates: date("handover_dates")
      .array()
      .default(sql`'{}'::date[]`)
      .notNull(),
    id: uuid("id").primaryKey(),
    opensAt: timestamp("opens_at").notNull(),
    /** The album of approved group photos the delivery note links to. */
    photosUrl: text("photos_url"),
    /** The programme a Wish donation is earmarked for; none leaves it unearmarked. */
    programmeId: uuid("programme_id").references(() => programme.id, {
      onDelete: "restrict",
    }),
    /** Set when the totals were published; the feed's `results` is null before. */
    resultsPublishedAt: timestamp("results_published_at"),
    /** The season's name in public addresses and the feed, for example "2027". */
    slug: text("slug").notNull(),
    status: giftCampaignStatusEnum("status").default("draft").notNull(),
    title: text("title").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [uniqueIndex("gift_campaign_slug_uidx").on(t.slug)]
);

/**
 * A group photo of a handover day, uploaded by a coordinator. The website
 * shows it only once a coordinator has checked it and the results are out.
 */
export const giftPhoto = privateSchema.table(
  "gift_photo",
  {
    /** What the photo shows, the website's alt text. Never a child's name. */
    alt: text("alt").notNull(),
    approvedAt: timestamp("approved_at"),
    approvedBy: text("approved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => giftCampaign.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull(),
    id: uuid("id").primaryKey(),
    objectKey: text("object_key").notNull(),
    uploadedBy: text("uploaded_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [index("gift_photo_campaign_idx").on(t.campaignId)]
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
    /** The Basket holding the Wish (Held) or that paid for it (Funded). */
    basketId: uuid("basket_id").references((): AnyPgColumn => giftBasket.id, {
      onDelete: "set null",
    }),
    /** The company Block the Wish is assigned to: Held until paid, then Funded. */
    blockId: uuid("block_id").references((): AnyPgColumn => giftBlock.id, {
      onDelete: "set null",
    }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => giftCampaign.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at").notNull(),
    id: uuid("id").primaryKey(),
    boughtAt: timestamp("bought_at"),
    handedOverAt: timestamp("handed_over_at"),
    /** The Item name, copied so the Wish reads alone; renaming the Item rewrites it. */
    item: text("item").notNull(),
    neighbourhood: text("neighbourhood").notNull(),
    /** What the donor paid; a later price change never touches it. */
    paidPricePaise: bigint("paid_price_paise", { mode: "number" }),
    pricePaise: bigint("price_paise", { mode: "number" }).notNull(),
    /** The only id that leaves the dashboard. */
    publicId: text("public_id").notNull(),
    state: giftWishStateEnum("state").default("available").notNull(),
    /** What was bought instead, when the Item could not be had. */
    substituteNote: text("substitute_note"),
    updatedAt: timestamp("updated_at").notNull(),
    /** Set when a coordinator takes the Wish off the list; the row stays. */
    withdrawnAt: timestamp("withdrawn_at"),
  },
  (t) => [
    uniqueIndex("gift_wish_public_id_uidx").on(t.publicId),
    index("gift_wish_campaign_state_idx").on(t.campaignId, t.state),
    index("gift_wish_basket_idx").on(t.basketId),
    index("gift_wish_block_idx").on(t.blockId),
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

export const giftBasketStatusEnum = privateSchema.enum(
  "gift_basket_status",
  giftBasketStatusValues
);
export const giftBasketWishResultEnum = privateSchema.enum(
  "gift_basket_wish_result",
  giftBasketWishResultValues
);
export const giftMessageStatusEnum = privateSchema.enum(
  "gift_message_status",
  giftMessageStatusValues
);
export const giftSignOffKindEnum = privateSchema.enum(
  "gift_sign_off_kind",
  giftSignOffKindValues
);

/**
 * The Wishes one donor pays for in one payment. The id is random (UUIDv4,
 * not the usual v7): the website holds it as the only key to confirm or
 * release, so it must not be guessable from another Basket's.
 */
export const giftBasket = privateSchema.table(
  "gift_basket",
  {
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => giftCampaign.id, { onDelete: "restrict" }),
    city: text("city"),
    /** The website's key for one press of Pay; a repeat finds this Basket. */
    clientKey: uuid("client_key"),
    createdAt: timestamp("created_at").notNull(),
    /** Contact details and words are deleted 90 days after the handover (`applyRetention`). */
    donorEmail: text("donor_email"),
    donorName: text("donor_name").notNull(),
    donorPhone: text("donor_phone"),
    /** The Fundraiser the donor came through, as sent; linked when Fundraisers exist. */
    fundraiserShowAs: text("fundraiser_show_as"),
    fundraiserSlug: text("fundraiser_slug"),
    /** Set when the donor asked not to get the note after the handover. */
    handoverNoteOptOutAt: timestamp("handover_note_opt_out_at"),
    holdExpiresAt: timestamp("hold_expires_at").notNull(),
    id: uuid("id").primaryKey(),
    /** The donor's words for every child, unless a Wish has its own. */
    message: text("message"),
    /** The wishlist privacy notice the donor accepted, and when. */
    noticeAcceptedAt: timestamp("notice_accepted_at").notNull(),
    noticeVersion: text("notice_version").notNull(),
    /** Our reference: the Razorpay order's receipt and its one note. */
    orderRef: text("order_ref").notNull(),
    paidAt: timestamp("paid_at"),
    /** Only with `wants80g`; cleared when an unpaid Basket expires. */
    pan: text("pan"),
    paymentId: text("payment_id"),
    pincode: text("pincode"),
    razorpayOrderId: text("razorpay_order_id"),
    /**
     * The automatic refund for Wishes someone else took: its amount is set
     * once, when the payment is settled, and its id once Razorpay made it.
     * A refund finance makes for one Wish is not counted here.
     */
    refundId: text("refund_id"),
    refundPaise: bigint("refund_paise", { mode: "number" })
      .default(0)
      .notNull(),
    signOffKind: giftSignOffKindEnum("sign_off_kind").notNull(),
    signOffText: text("sign_off_text"),
    state: text("state"),
    status: giftBasketStatusEnum("status").default("open").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    wants80g: boolean("wants_80g").default(false).notNull(),
    /**
     * The donor ticked WhatsApp at checkout. Honoured only on a notice that
     * covers it (`giftNoticeCoversWhatsApp`).
     */
    whatsappOptIn: boolean("whatsapp_opt_in").default(false).notNull(),
  },
  (t) => [
    uniqueIndex("gift_basket_order_ref_uidx").on(t.orderRef),
    uniqueIndex("gift_basket_razorpay_order_uidx").on(t.razorpayOrderId),
    uniqueIndex("gift_basket_client_key_uidx").on(t.clientKey),
    index("gift_basket_open_hold_idx").on(t.status, t.holdExpiresAt),
  ]
);

/** One Wish of a Basket: its price then, the donor's words and the outcome. */
export const giftBasketWish = privateSchema.table(
  "gift_basket_wish",
  {
    basketId: uuid("basket_id")
      .notNull()
      .references(() => giftBasket.id, { onDelete: "cascade" }),
    /** The text the Card prints, once a coordinator has settled the Message. */
    cardText: text("card_text"),
    messageStatus: giftMessageStatusEnum("message_status")
      .default("none")
      .notNull(),
    messageText: text("message_text"),
    pricePaise: bigint("price_paise", { mode: "number" }).notNull(),
    result: giftBasketWishResultEnum("result").default("pending").notNull(),
    wishId: uuid("wish_id")
      .notNull()
      .references(() => giftWish.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.basketId, t.wishId] }),
    index("gift_basket_wish_wish_idx").on(t.wishId),
  ]
);

export const giftAttentionKindEnum = privateSchema.enum(
  "gift_attention_kind",
  giftAttentionKindValues
);
export const giftAttentionResolutionEnum = privateSchema.enum(
  "gift_attention_resolution",
  giftAttentionResolutionValues
);

/**
 * A payment a person must look at: it matched no Basket, its amount differs
 * from its Basket's, or its automatic refund failed. One row per kind and
 * payment; open until `resolvedAt` is set.
 */
export const giftAttention = privateSchema.table(
  "gift_attention",
  {
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    basketId: uuid("basket_id").references(() => giftBasket.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull(),
    id: uuid("id").primaryKey(),
    kind: giftAttentionKindEnum("kind").notNull(),
    paymentId: text("payment_id").notNull(),
    resolution: giftAttentionResolutionEnum("resolution"),
    resolvedAt: timestamp("resolved_at"),
    resolvedBy: text("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    uniqueIndex("gift_attention_kind_payment_uidx").on(t.kind, t.paymentId),
    index("gift_attention_open_idx").on(t.resolvedAt),
  ]
);

export const giftFundraiserStatusEnum = privateSchema.enum(
  "gift_fundraiser_status",
  giftFundraiserStatusValues
);

/**
 * A donor-made page that counts the Wishes funded through it. It holds no
 * money and reserves no Wishes: a Basket names it by slug. The organiser has
 * no account; the emailed management token, stored hashed, is their key.
 */
export const giftFundraiser = privateSchema.table(
  "gift_fundraiser",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => giftCampaign.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull(),
    /** Set when the organiser first opens the management link. */
    emailConfirmedAt: timestamp("email_confirmed_at"),
    goalWishes: integer("goal_wishes").notNull(),
    id: uuid("id").primaryKey(),
    /** Deleted 90 days after the handover, with the donors' contact details. */
    organiserEmail: text("organiser_email"),
    organiserName: text("organiser_name").notNull(),
    organiserPhone: text("organiser_phone"),
    /** An edit to a live page, shown only once a coordinator approves it. */
    pendingStory: text("pending_story"),
    pendingTitle: text("pending_title"),
    slug: text("slug").notNull(),
    status: giftFundraiserStatusEnum("status").default("unconfirmed").notNull(),
    story: text("story").notNull(),
    title: text("title").notNull(),
    tokenHash: text("token_hash").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("gift_fundraiser_slug_uidx").on(t.slug),
    uniqueIndex("gift_fundraiser_token_uidx").on(t.tokenHash),
    index("gift_fundraiser_campaign_status_idx").on(t.campaignId, t.status),
  ]
);

export const giftBlockKindEnum = privateSchema.enum(
  "gift_block_kind",
  giftBlockKindValues
);

/**
 * Wishes a coordinator assigned to a company. A transfer Block's Wishes are
 * Held from the commitment and Funded once finance records the transfer; an
 * unpaid one's are Covered at close. An in-kind Block's company buys the
 * gifts and has them delivered, so its Wishes are Funded from the import.
 */
export const giftBlock = privateSchema.table(
  "gift_block",
  {
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    bankReference: text("bank_reference"),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => giftCampaign.id, { onDelete: "cascade" }),
    /** Set when the company withdrew before paying; its Wishes were freed. */
    cancelledAt: timestamp("cancelled_at"),
    commitmentDate: date("commitment_date").notNull(),
    commitmentReference: text("commitment_reference").notNull(),
    companyName: text("company_name").notNull(),
    createdAt: timestamp("created_at").notNull(),
    /** The company's Fundraiser, which then shows its name, logo and Block. */
    fundraiserId: uuid("fundraiser_id").references(() => giftFundraiser.id, {
      onDelete: "set null",
    }),
    greetingApprovedAt: timestamp("greeting_approved_at"),
    greetingText: text("greeting_text"),
    id: uuid("id").primaryKey(),
    kind: giftBlockKindEnum("kind").notNull().default("transfer"),
    /** The uploaded logo in R2; the dashboard serves it to the website. */
    logoKey: text("logo_key"),
    /** Finance only, for the 80G receipt. Encrypted; see packages/db/src/encryption.ts. */
    pan: text("pan"),
    /** The PAN's last four characters in clear, for the masked display. */
    panLast4: text("pan_last4"),
    receivedOn: date("received_on"),
    updatedAt: timestamp("updated_at").notNull(),
    wishCount: integer("wish_count").notNull(),
  },
  (t) => [index("gift_block_campaign_idx").on(t.campaignId)]
);
