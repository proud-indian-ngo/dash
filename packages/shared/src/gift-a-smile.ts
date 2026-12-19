/**
 * Gift a Smile wishlist: states, labels and the rules both the dashboard and
 * the server apply. See docs/architecture/gift-a-smile.md.
 */

import { formatPaise } from "./money";

export const GIFT_A_SMILE_PERMISSION = "gift_a_smile.manage";

export const giftCampaignStatusValues = [
  "draft",
  "open",
  "closed",
  "handed_over",
] as const;
export type GiftCampaignStatus = (typeof giftCampaignStatusValues)[number];

export const GIFT_CAMPAIGN_STATUS_LABELS: Record<GiftCampaignStatus, string> = {
  closed: "Closed",
  draft: "Draft",
  handed_over: "Handed over",
  open: "Open",
};

export const wishStateValues = [
  "available",
  "held",
  "funded",
  "covered",
  "bought",
  "handed_over",
] as const;
export type WishState = (typeof wishStateValues)[number];

export const WISH_STATE_LABELS: Record<WishState, string> = {
  available: "Available",
  bought: "Bought",
  covered: "Covered",
  funded: "Funded",
  handed_over: "Handed over",
  held: "Held",
};

/** Ages outside this range are flagged at import, never refused. */
export const WISH_AGE_MIN = 3;
export const WISH_AGE_MAX = 18;

/**
 * What the website shows for a Campaign. A wishlist a coordinator has opened
 * goes live at its opening time and stops taking Baskets at its closing time;
 * turning the unpicked Wishes into Covered still waits for the coordinator.
 */
export function publicCampaignStatus(
  campaign: { closesAt: number; opensAt: number; status: GiftCampaignStatus },
  now: number
): GiftCampaignStatus {
  if (campaign.status !== "open") {
    return campaign.status;
  }
  if (now < campaign.opensAt) {
    return "draft";
  }
  return now >= campaign.closesAt ? "closed" : "open";
}

// No 0, 1, i, l or o, so an id read aloud or copied by hand is unambiguous.
const PUBLIC_ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const WISH_PUBLIC_ID_LENGTH = 8;

/** A Wish's public id: random, so one id says nothing about the next. */
export function generateWishPublicId(): string {
  const size = PUBLIC_ID_ALPHABET.length;
  // Bytes at or above the largest multiple of the alphabet size are dropped,
  // so every character is equally likely.
  const limit = 256 - (256 % size);
  let id = "";
  while (id.length < WISH_PUBLIC_ID_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < limit && id.length < WISH_PUBLIC_ID_LENGTH) {
        id += PUBLIC_ID_ALPHABET[byte % size];
      }
    }
  }
  return id;
}

const fold = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

/** Children who share a name at one centre, ignoring case and spacing: namesakes, or the same child. */
export function wishChildKey(fullName: string, centre: string): string {
  return `${fold(fullName)}|${fold(centre)}`;
}

export interface WishChildFacts {
  age: number;
  centre: string;
  className: string;
  fullName: string;
  gender: string;
  item: string;
}

/**
 * A repeated Wish: the same name and centre with the same class, gender, age
 * and Item. A namesake who differs in any of these is another child.
 */
export function wishRepeatKey(child: WishChildFacts): string {
  return [
    wishChildKey(child.fullName, child.centre),
    fold(child.className),
    fold(child.gender),
    child.age,
    fold(child.item),
  ].join("|");
}

const IMPORT_COLUMNS = [
  { aliases: ["child name", "name", "full name"], key: "fullName" },
  { aliases: ["first name"], key: "firstName", optional: true },
  { aliases: ["age"], key: "age" },
  { aliases: ["neighbourhood", "neighborhood", "area"], key: "neighbourhood" },
  { aliases: ["centre", "center"], key: "centre" },
  { aliases: ["gender"], key: "gender" },
  { aliases: ["class", "grade"], key: "className", optional: true },
  { aliases: ["item", "wish", "gift"], key: "item" },
  { aliases: ["company"], key: "company", optional: true },
] as const;

type ImportColumnKey = (typeof IMPORT_COLUMNS)[number]["key"];

const IMPORT_COLUMN_LABELS: Record<ImportColumnKey, string> = {
  age: "Age",
  centre: "Centre",
  className: "Class",
  company: "Company",
  firstName: "First name",
  fullName: "Child name",
  gender: "Gender",
  item: "Item",
  neighbourhood: "Neighbourhood",
};

/** The header row of the sheet, as the import page describes it. */
export const WISH_IMPORT_HEADERS: readonly string[] = IMPORT_COLUMNS.map(
  (column) => IMPORT_COLUMN_LABELS[column.key]
);

export type WishImportIssue =
  | { field: string; kind: "missing_field" }
  | { kind: "duplicate_child" }
  | { kind: "namesake" }
  | { kind: "invalid_age" }
  | { kind: "odd_age" }
  | { kind: "unknown_item" }
  | { kind: "unknown_company" }
  | { kind: "unreadable" };

export function wishImportIssueLabel(issue: WishImportIssue): string {
  switch (issue.kind) {
    case "missing_field": {
      return `${issue.field} is missing`;
    }
    case "duplicate_child": {
      return "Same child and Item as another row or a Wish already on the list";
    }
    case "namesake": {
      return "Same name and centre as another child: check it is a different child";
    }
    case "invalid_age": {
      return "Age is not a whole number";
    }
    case "odd_age": {
      return `Age is outside ${WISH_AGE_MIN} to ${WISH_AGE_MAX}`;
    }
    case "unknown_item": {
      return "Item is not on the Campaign's Item list";
    }
    case "unknown_company": {
      return "Company has no in-kind Block: add it under Companies first";
    }
    default: {
      return "The row could not be read as CSV";
    }
  }
}

/** An odd age or a namesake is worth a look but the row still imports. */
export const isBlockingWishImportIssue = (issue: WishImportIssue): boolean =>
  issue.kind !== "odd_age" && issue.kind !== "namesake";

export interface WishImportRow {
  age: number | null;
  centre: string;
  className: string;
  /** The in-kind Block's company as the dashboard spells it, the cell when unknown, or null. */
  company: string | null;
  firstName: string;
  fullName: string;
  gender: string;
  issues: WishImportIssue[];
  /** The Item's name as the Campaign spells it, or the cell when unknown. */
  item: string;
  /** The row's line in the sheet, counting the header as line 1. */
  line: number;
  neighbourhood: string;
  pricePaise: number | null;
}

export interface WishImportReview {
  /** Rows going to a company that buys the gifts itself, by company. */
  companies: { count: number; name: string }[];
  flagged: number;
  importable: number;
  items: { count: number; name: string; pricePaise: number }[];
  /** Required columns the file lacks; when any, no row is read. */
  missingColumns: string[];
  neighbourhoods: { count: number; name: string }[];
  rows: WishImportRow[];
}

export const isImportableWishRow = (row: WishImportRow): boolean =>
  !row.issues.some(isBlockingWishImportIssue);

function countBy<T>(values: readonly T[], key: (value: T) => string) {
  const counts = new Map<string, { count: number; first: T }>();
  for (const value of values) {
    const k = key(value);
    const seen = counts.get(k);
    if (seen) {
      seen.count += 1;
    } else {
      counts.set(k, { count: 1, first: value });
    }
  }
  return [...counts.values()];
}

/**
 * Checks a parsed sheet against the Campaign's Item list and the children
 * already on it. Pure, so the preview and the confirmed import agree.
 */
export function reviewWishImport(input: {
  /** The companies with an in-kind Block on the Campaign. */
  companies?: readonly string[];
  existingChildren: readonly WishChildFacts[];
  headers: readonly string[];
  items: readonly { name: string; pricePaise: number }[];
  /** Per row, set when the CSV reader could not read it cleanly. */
  rowIssues?: readonly (string | null)[];
  rows: readonly Record<string, string>[];
}): WishImportReview {
  const headerFor = new Map<ImportColumnKey, string>();
  for (const column of IMPORT_COLUMNS) {
    const found = input.headers.find((header) =>
      (column.aliases as readonly string[]).includes(
        header.trim().toLowerCase()
      )
    );
    if (found !== undefined) {
      headerFor.set(column.key, found);
    }
  }
  const missingColumns = IMPORT_COLUMNS.filter(
    (column) => !("optional" in column) && !headerFor.has(column.key)
  ).map((column) => IMPORT_COLUMN_LABELS[column.key]);
  if (missingColumns.length > 0) {
    return {
      companies: [],
      flagged: 0,
      importable: 0,
      items: [],
      missingColumns,
      neighbourhoods: [],
      rows: [],
    };
  }

  const itemByName = new Map(
    input.items.map((item) => [item.name.trim().toLowerCase(), item])
  );
  const seenNames = new Set(
    input.existingChildren.map((child) =>
      wishChildKey(child.fullName, child.centre)
    )
  );
  const seenWishes = new Set(input.existingChildren.map(wishRepeatKey));
  const companyByName = new Map(
    (input.companies ?? []).map((name) => [fold(name), name])
  );

  const rows = input.rows.map((record, index): WishImportRow => {
    const cell = (key: ImportColumnKey) => {
      const header = headerFor.get(key);
      return header === undefined ? "" : (record[header] ?? "").trim();
    };
    const issues: WishImportIssue[] = [];
    const fullName = cell("fullName").replace(/\s+/g, " ");
    const centre = cell("centre");
    const itemCell = cell("item");
    const item = itemByName.get(itemCell.toLowerCase());
    const ageCell = cell("age");
    const age = /^\d{1,3}$/.test(ageCell) ? Number(ageCell) : null;
    const companyCell = cell("company").replace(/\s+/g, " ");
    const company = companyByName.get(fold(companyCell));

    if (input.rowIssues?.[index]) {
      issues.push({ kind: "unreadable" });
    } else {
      for (const column of IMPORT_COLUMNS) {
        if (!("optional" in column) && cell(column.key) === "") {
          issues.push({
            field: IMPORT_COLUMN_LABELS[column.key],
            kind: "missing_field",
          });
        }
      }
      if (itemCell !== "" && !item) {
        issues.push({ kind: "unknown_item" });
      }
      if (companyCell !== "" && !company) {
        issues.push({ kind: "unknown_company" });
      }
      if (ageCell !== "" && age === null) {
        issues.push({ kind: "invalid_age" });
      } else if (age !== null && (age < WISH_AGE_MIN || age > WISH_AGE_MAX)) {
        issues.push({ kind: "odd_age" });
      }
      if (fullName !== "" && centre !== "") {
        const name = wishChildKey(fullName, centre);
        const wish = wishRepeatKey({
          age: age ?? -1,
          centre,
          className: cell("className"),
          fullName,
          gender: cell("gender"),
          item: item?.name ?? itemCell,
        });
        if (seenWishes.has(wish)) {
          issues.push({ kind: "duplicate_child" });
        } else if (seenNames.has(name)) {
          issues.push({ kind: "namesake" });
        }
        seenNames.add(name);
        seenWishes.add(wish);
      }
    }

    return {
      age,
      centre,
      className: cell("className"),
      company: company ?? (companyCell || null),
      firstName: cell("firstName") || (fullName.split(" ")[0] ?? ""),
      fullName,
      gender: cell("gender"),
      issues,
      item: item?.name ?? itemCell,
      line: index + 2,
      neighbourhood: cell("neighbourhood").replace(/\s+/g, " "),
      pricePaise: item?.pricePaise ?? null,
    };
  });

  const importableRows = rows.filter(isImportableWishRow);
  return {
    companies: countBy(
      importableRows.filter((row) => row.company !== null),
      (row) => row.company ?? ""
    )
      .map(({ count, first }) => ({ count, name: first.company ?? "" }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    flagged: rows.filter((row) => row.issues.length > 0).length,
    importable: importableRows.length,
    items: countBy(importableRows, (row) => row.item)
      .map(({ count, first }) => ({
        count,
        name: first.item,
        pricePaise: first.pricePaise ?? 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    missingColumns: [],
    neighbourhoods: countBy(importableRows, (row) => row.neighbourhood)
      .map(({ count, first }) => ({ count, name: first.neighbourhood }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    rows,
  };
}

/** A Campaign as the public API reads it. */
export interface PublicGiftCampaignSource {
  closesAt: number;
  handoverDates: string[];
  opensAt: number;
  /** The published results' photos; null or absent until results are published. */
  resultPhotos?: { alt: string; url: string }[] | null;
  slug: string;
  status: GiftCampaignStatus;
  title: string;
}

/** A Wish as the public API reads it: no child, no internal id. */
export interface PublicGiftWishSource {
  age: number;
  item: string;
  neighbourhood: string;
  /** Whether a donor's Basket paid for it; only the results count it. */
  paidByDonor?: boolean;
  /** Whether a company's paid Block covers it. */
  viaCompany?: boolean;
  /** Whether that Basket came through an approved Fundraiser. */
  viaFundraiser?: boolean;
  pricePaise: number;
  publicId: string;
  state: WishState;
}

export interface GiftFeedResults {
  byCompanies: number;
  byDonors: number;
  byFundraisers: number;
  covered: number;
  granted: number;
  neighbourhoods: string[];
  photos: { alt: string; url: string }[];
}

export interface GiftFeedWish {
  age: number;
  id: string;
  item: string;
  neighbourhood: string;
  /** Whole rupees. */
  price: number;
}

export type GiftFeedResponse =
  | { campaign: null }
  | {
      campaign: {
        closesAt: string;
        handoverDates: string[];
        opensAt: string;
        results: GiftFeedResults | null;
        slug: string;
        status: GiftCampaignStatus;
        title: string;
      };
      wishes: GiftFeedWish[];
    };

export interface GiftStatusResponse {
  counts: { available: number; funded: number; total: number };
  /** Every Wish past Available and Held. */
  funded: string[];
  status: GiftCampaignStatus;
  /** Wishes on Hold in someone's basket. */
  unavailable: string[];
}

/** `GET /api/gift-a-smile/feed`. Each field is copied by name, so a new column never leaks. */
export function buildGiftFeed(
  campaign: PublicGiftCampaignSource | null,
  wishes: readonly PublicGiftWishSource[],
  now: number
): GiftFeedResponse {
  if (!campaign) {
    return { campaign: null };
  }
  const status = publicCampaignStatus(campaign, now);
  return {
    campaign: {
      closesAt: new Date(campaign.closesAt).toISOString(),
      handoverDates: campaign.handoverDates,
      opensAt: new Date(campaign.opensAt).toISOString(),
      results: campaign.resultPhotos
        ? buildGiftResults(
            wishes.map((wish) => ({
              neighbourhood: wish.neighbourhood,
              paidByDonor: wish.paidByDonor ?? false,
              state: wish.state,
              viaCompany: wish.viaCompany ?? false,
              viaFundraiser: wish.viaFundraiser ?? false,
            })),
            campaign.resultPhotos
          )
        : null,
      slug: campaign.slug,
      status,
      title: campaign.title,
    },
    wishes:
      status === "draft"
        ? []
        : wishes.map((wish) => ({
            age: wish.age,
            id: wish.publicId,
            item: wish.item,
            neighbourhood: wish.neighbourhood,
            price: wish.pricePaise / 100,
          })),
  };
}

/** `GET /api/gift-a-smile/status`: which Wishes can be chosen right now. */
export function buildGiftStatus(
  campaign: Pick<
    PublicGiftCampaignSource,
    "closesAt" | "opensAt" | "status"
  > | null,
  wishes: readonly Pick<PublicGiftWishSource, "publicId" | "state">[],
  now: number
): GiftStatusResponse {
  const status = campaign ? publicCampaignStatus(campaign, now) : "draft";
  const unavailable: string[] = [];
  const funded: string[] = [];
  let total = 0;
  if (status !== "draft") {
    for (const wish of wishes) {
      total += 1;
      if (wish.state === "held") {
        unavailable.push(wish.publicId);
      } else if (wish.state !== "available") {
        funded.push(wish.publicId);
      }
    }
  }
  return {
    counts: {
      available: total - unavailable.length - funded.length,
      funded: funded.length,
      total,
    },
    funded,
    status,
    unavailable,
  };
}

const LOCALHOST_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * The origin to name in `Access-Control-Allow-Origin`, or null to send none:
 * the website, and localhost outside production.
 */
export function giftCorsOrigin(
  origin: string | null,
  websiteOrigin: string,
  allowLocalhost: boolean
): string | null {
  if (!origin) {
    return null;
  }
  if (origin === websiteOrigin) {
    return origin;
  }
  return allowLocalhost && LOCALHOST_ORIGIN.test(origin) ? origin : null;
}

/** A Hold lasts this long from Pay pressed. */
export const GIFT_HOLD_MINUTES = 20;
/** The website gives Razorpay Checkout this long, well inside the Hold. */
export const GIFT_CHECKOUT_TIMEOUT_SECONDS = 480;
export const GIFT_BASKET_MAX_WISHES = 10;
export const GIFT_MESSAGE_MAX_LENGTH = 200;

/** How a company gives: it pays us by bank transfer, or buys the gifts and has them delivered. */
export const giftBlockKindValues = ["transfer", "in_kind"] as const;

export const giftBasketStatusValues = [
  "open",
  "paid",
  "partly_refunded",
  "refunded",
  "expired",
] as const;
export type GiftBasketStatus = (typeof giftBasketStatusValues)[number];

/** What became of one Wish of a Basket once its payment was looked at. */
export const giftBasketWishResultValues = [
  "pending",
  "funded",
  "refunded",
] as const;
export type GiftBasketWishResult = (typeof giftBasketWishResultValues)[number];

export const giftMessageStatusValues = [
  "none",
  "pending",
  "approved",
  "edited",
  "dropped",
] as const;

export const giftSignOffKindValues = [
  "first_name",
  "custom",
  "friend",
] as const;
export type GiftSignOffKind = (typeof giftSignOffKindValues)[number];

/**
 * A paid Basket, Wish by Wish: a Wish still held for this Basket, or free
 * again because the Hold lapsed, is funded; one someone else took is refunded.
 */
export function settleBasketWishes(
  basketId: string,
  wishes: readonly {
    basketId: string | null;
    pricePaise: number;
    state: WishState;
    wishId: string;
    withdrawn: boolean;
  }[]
): {
  funded: string[];
  refunded: string[];
  refundPaise: number;
  status: Extract<GiftBasketStatus, "paid" | "partly_refunded" | "refunded">;
} {
  const funded: string[] = [];
  const refunded: string[] = [];
  let refundPaise = 0;
  for (const wish of wishes) {
    const ours = wish.state === "held" && wish.basketId === basketId;
    if (!wish.withdrawn && (ours || wish.state === "available")) {
      funded.push(wish.wishId);
    } else {
      refunded.push(wish.wishId);
      refundPaise += wish.pricePaise;
    }
  }
  let status: "paid" | "partly_refunded" | "refunded" = "paid";
  if (refunded.length > 0) {
    status = funded.length > 0 ? "partly_refunded" : "refunded";
  }
  return { funded, refundPaise, refunded, status };
}

/** The standard greeting's sign-off for each choice at checkout. */
export function giftSignOff(
  kind: GiftSignOffKind,
  donorName: string,
  text: string | null
): string {
  if (kind === "custom" && text?.trim()) {
    return text.trim();
  }
  if (kind === "first_name") {
    return donorName.trim().split(/\s+/)[0] ?? "A friend";
  }
  return "A friend";
}

interface GiftMessageWish {
  age: number;
  item: string;
  neighbourhood: string;
  pricePaise: number;
}

/**
 * The last wishlist notice that did not tell donors about the note after
 * the handover. Notice versions are the dates the website publishes them
 * on, so a later one compares greater as text.
 */
export const GIFT_NOTICE_BEFORE_HANDOVER_NOTE = "2026-12-10";

/**
 * Whether the notice a donor accepted covers the one note after the
 * handover. That accepted, versioned notice is the consent to send it.
 */
export function giftNoticeCoversHandoverNote(noticeVersion: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}/.test(noticeVersion) &&
    noticeVersion > GIFT_NOTICE_BEFORE_HANDOVER_NOTE
  );
}

/**
 * The first wishlist notice that tells donors they can have the confirmation
 * and the note after the handover on WhatsApp as well, when they tick it.
 */
export const GIFT_NOTICE_WITH_WHATSAPP = "2026-12-12";

/** Whether the notice a donor accepted covers WhatsApp, for a donor who ticked it. */
export function giftNoticeCoversWhatsApp(noticeVersion: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}/.test(noticeVersion) &&
    noticeVersion >= GIFT_NOTICE_WITH_WHATSAPP
  );
}

/** Ages read with "an": an 8-year-old, an 11-year-old, an 18-year-old. */
const AN_AGES = new Set([8, 11, 18]);

/** One titled list of Wishes in a donor email, each as its own note. */
export interface GiftDonorWishList {
  title: string;
  /** Only for two or more Wishes. */
  total?: string;
  wishes: { child: string; item: string; price: string }[];
}

/**
 * The email after a payment: the confirmation, or the "wish taken" note when
 * part or all was refunded. Children appear by age and Neighbourhood only.
 */
export function buildGiftDonorMessage(input: {
  funded: readonly GiftMessageWish[];
  /** Where the donor says no to the note after the handover; null when none will be sent. */
  handoverNoteOptOutUrl?: string | null;
  refunded: readonly GiftMessageWish[];
  wants80g: boolean;
}): {
  heading: string;
  lists: GiftDonorWishList[];
  /** The way out of the note after the handover, as a link; null when none will be sent. */
  note: { label: string; text: string; url: string } | null;
  paragraphs: string[];
  subject: string;
} {
  const total = (wishes: readonly GiftMessageWish[]) =>
    formatPaise(wishes.reduce((sum, wish) => sum + wish.pricePaise, 0));
  const list = (title: string, wishes: readonly GiftMessageWish[]) => ({
    title,
    total: wishes.length > 1 ? total(wishes) : undefined,
    wishes: wishes.map((wish) => ({
      child: `${AN_AGES.has(wish.age) ? "An" : "A"} ${wish.age}-year-old in ${wish.neighbourhood}`,
      item: wish.item,
      price: formatPaise(wish.pricePaise),
    })),
  });
  const lists: GiftDonorWishList[] = [];
  if (input.funded.length > 0) {
    lists.push(list("Wishes you funded", input.funded));
  }
  if (input.refunded.length > 0) {
    lists.push(list("Already taken, refunded", input.refunded));
  }
  const paragraphs: string[] = [];
  let subject: string;
  let heading: string;
  if (input.funded.length === 0) {
    subject = `Your Gift a Smile ${input.refunded.length === 1 ? "wish was" : "wishes were"} already taken`;
    heading = "Someone else got there first";
    paragraphs.push(
      `Another donor paid for ${input.refunded.length === 1 ? "this wish" : "these wishes"} moments before your payment arrived, so your payment of ${total(input.refunded)} is being refunded in full. Refunds reach the original payment method in 5 to 7 working days.`,
      "Other wishes may still be open on the wishlist."
    );
  } else {
    const gifts = `${input.funded.length} ${input.funded.length === 1 ? "gift" : "gifts"}`;
    if (input.refunded.length > 0) {
      subject = `One of your Gift a Smile wishes was already taken`;
      heading = "Thank you, with one change";
      paragraphs.push(
        `Thank you for ${gifts}, ${total(input.funded)} in all. Another donor paid for ${input.refunded.length === 1 ? "one wish" : `${input.refunded.length} wishes`} moments before your payment arrived, so ${total(input.refunded)} is being refunded. Refunds reach the original payment method in 5 to 7 working days.`
      );
    } else {
      subject = `Thank you for ${gifts} with Gift a Smile`;
      heading =
        input.funded.length === 1
          ? "Thank you. 1 wish is on the way."
          : `Thank you. ${input.funded.length} wishes are on the way.`;
      paragraphs.push(
        `We have received ${total(input.funded)} for ${gifts}. Our volunteers will buy and hand over each one, with your message on its card.`
      );
    }
    paragraphs.push(
      "Prices include everything. If a gift costs a little more we cover the difference, and anything left over stays with Gift a Smile."
    );
    paragraphs.push(
      `Your ${input.wants80g ? "80G receipt" : "receipt"} will follow in a separate email once the donation is recorded.`
    );
  }
  const note =
    input.funded.length > 0 && input.handoverNoteOptOutUrl
      ? {
          label: "Tell us here.",
          text: "After the handover we will send you one more note, with group photos of the day, by email and on WhatsApp if you asked for that. Would you rather not get it?",
          url: input.handoverNoteOptOutUrl,
        }
      : null;
  return { heading, lists, note, paragraphs, subject };
}

/**
 * Keys a Basket's payment carries in its staged import row, beside the
 * donor's details: what makes the donation a Gift a Smile one.
 */
export const GIFT_RAW_KEYS = {
  basket: "gift.basket",
  noticeVersion: "gift.notice_version",
  programmeId: "gift.programme_id",
  /** "yes" or "no": whether the donor asked for the 80G receipt. */
  wants80g: "gift.wants_80g",
} as const;

/** The Gift a Smile facts of a staged payment, or null for any other payment. */
export function giftMarkers(raw: Readonly<Record<string, string>>): {
  noticeVersion: string;
  orderRef: string;
  programmeId: string | null;
  /** Null for a payment staged before the Basket recorded the choice. */
  wants80g: boolean | null;
} | null {
  const orderRef = raw[GIFT_RAW_KEYS.basket];
  if (!orderRef) {
    return null;
  }
  return {
    noticeVersion: raw[GIFT_RAW_KEYS.noticeVersion] ?? "",
    orderRef,
    programmeId: raw[GIFT_RAW_KEYS.programmeId] || null,
    wants80g:
      raw[GIFT_RAW_KEYS.wants80g] === "yes"
        ? true
        : raw[GIFT_RAW_KEYS.wants80g] === "no"
          ? false
          : null,
  };
}

/** Why a Basket's gift is marked not for 80G, as its eligibility reason. */
export const GIFT_NO_80G_REASON =
  "The donor didn't ask for an 80G receipt at the Gift a Smile checkout.";

/** How a Basket's donor is recorded in `private.collection_event`. */
export const GIFT_COLLECTION_CHANNEL = "gift_a_smile_checkout";
export const GIFT_COLLECTION_NOTE =
  "Given by the donor at the Gift a Smile checkout on proudindian.ngo, after accepting the wishlist privacy notice.";

export type GiftMessageFlag = "email" | "handle" | "link" | "phone";

const EMAIL_IN_TEXT = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const LINK_IN_TEXT =
  /(https?:\/\/|www\.)\S+|\b[\w-]+\.(com|in|org|net|co|io|me|ly|app)\b/i;
const HANDLE_IN_TEXT = /(^|\s)@\w{2,}/;
/** Eight or more digits, allowing spaces, dashes and a leading plus. */
const PHONE_IN_TEXT = /\+?\d(?:[\s-]?\d){7,}/;

/**
 * What a coordinator should look at before approving a Message: anything a
 * child could use to reach the donor. A flag never drops a Message by itself.
 */
export function flagGiftMessage(text: string): GiftMessageFlag[] {
  const flags: GiftMessageFlag[] = [];
  const withoutEmails = text.replace(new RegExp(EMAIL_IN_TEXT, "g"), " ");
  if (EMAIL_IN_TEXT.test(text)) {
    flags.push("email");
  }
  if (HANDLE_IN_TEXT.test(withoutEmails)) {
    flags.push("handle");
  }
  if (LINK_IN_TEXT.test(withoutEmails)) {
    flags.push("link");
  }
  if (PHONE_IN_TEXT.test(text)) {
    flags.push("phone");
  }
  return flags;
}

export const GIFT_MESSAGE_FLAG_LABELS: Record<GiftMessageFlag, string> = {
  email: "Email address",
  handle: "Social handle",
  link: "Link",
  phone: "Phone number",
};

/** Printed when a donor wrote nothing, or their words were dropped. */
export const GIFT_STANDARD_GREETING =
  "This gift was chosen just for you. Enjoy it, keep learning, and keep smiling!";
export const GIFT_COVERED_SIGN_OFF = "Proud Indian";

export type GiftMessageStatus = (typeof giftMessageStatusValues)[number];

/** What one Card prints: the child's first name, the final words and who they are from. */
export function giftCardFor(input: {
  cardText: string | null;
  /** The paying company of a Block Wish, with its greeting once approved. */
  company?: { greeting: string | null; name: string } | null;
  donorName: string | null;
  firstName: string;
  messageStatus: GiftMessageStatus;
  paidByDonor: boolean;
  signOffKind: GiftSignOffKind | null;
  signOffText: string | null;
}): { firstName: string; signOff: string; text: string } {
  if (input.company) {
    return {
      firstName: input.firstName,
      signOff: input.company.name,
      text: input.company.greeting?.trim() || GIFT_STANDARD_GREETING,
    };
  }
  const settled =
    input.messageStatus === "approved" || input.messageStatus === "edited";
  // A typed sign-off is the donor's own words: it prints only once a
  // coordinator has approved the line, otherwise the Card says "A friend".
  const signOffKind =
    input.signOffKind === "custom" && !settled ? "friend" : input.signOffKind;
  return {
    firstName: input.firstName,
    signOff:
      input.paidByDonor && signOffKind
        ? giftSignOff(signOffKind, input.donorName ?? "", input.signOffText)
        : GIFT_COVERED_SIGN_OFF,
    text:
      input.paidByDonor && settled && input.cardText?.trim()
        ? input.cardText.trim()
        : GIFT_STANDARD_GREETING,
  };
}

/** Where the dashboard at `origin` serves an approved handover photo. */
export function giftPhotoUrlAt(origin: string, photoId: string): string {
  return new URL(`/api/gift-a-smile/photos/${photoId}`, origin).toString();
}

/** The totals the feed publishes after handover, split by who paid. */
export function buildGiftResults(
  wishes: readonly {
    neighbourhood: string;
    paidByDonor: boolean;
    state: WishState;
    viaCompany?: boolean;
    viaFundraiser?: boolean;
  }[],
  photos: readonly { alt: string; url: string }[]
): GiftFeedResults {
  const granted = wishes.filter((wish) => wish.state === "handed_over");
  const paid = granted.filter((wish) => wish.paidByDonor);
  const byFundraisers = paid.filter((wish) => wish.viaFundraiser).length;
  const byCompanies = granted.filter(
    (wish) => wish.viaCompany && !wish.paidByDonor
  ).length;
  return {
    byCompanies,
    byDonors: paid.length - byFundraisers,
    byFundraisers,
    covered: granted.length - paid.length - byCompanies,
    granted: granted.length,
    neighbourhoods: [
      ...new Set(granted.map((wish) => wish.neighbourhood)),
    ].sort(),
    photos: [...photos],
  };
}

/** Why a payment waits on the Needs attention list. */
export const giftAttentionKindValues = [
  "unmatched_payment",
  "amount_mismatch",
  "refund_failed",
  "second_payment",
] as const;
export type GiftAttentionKind = (typeof giftAttentionKindValues)[number];

export const GIFT_ATTENTION_KIND_LABELS: Record<GiftAttentionKind, string> = {
  amount_mismatch: "Amount differs from the Basket",
  refund_failed: "Automatic refund failed",
  second_payment: "Second payment for one Basket",
  unmatched_payment: "No Basket for this payment",
};

/** How a person settled a Needs attention item. */
export const giftAttentionResolutionValues = [
  "assigned",
  "kept",
  "refunded",
] as const;

/**
 * Refunds are for admins and finance (owner decision); a coordinator's
 * permission never reaches them.
 */
export const GIFT_REFUND_PERMISSION = "gift_a_smile.refund";

/** A company's bank transfer and its PAN stay with finance. */
export const GIFT_FINANCE_PERMISSION = "finance.manage";

/** A Fundraiser from creation to its end. Only `live` and `closed` are public. */
export const giftFundraiserStatusValues = [
  "unconfirmed",
  "pending",
  "live",
  "closed",
] as const;
export type GiftFundraiserStatus = (typeof giftFundraiserStatusValues)[number];

export const GIFT_FUNDRAISER_STATUS_LABELS: Record<
  GiftFundraiserStatus,
  string
> = {
  closed: "Closed",
  live: "Live",
  pending: "Waiting for approval",
  unconfirmed: "Email not confirmed",
};

/** What the website's forms allow; the API accepts the same. */
export const GIFT_FUNDRAISER_TITLE_MAX = 80;
export const GIFT_FUNDRAISER_STORY_MAX = 500;
export const GIFT_FUNDRAISER_GOAL_MAX = 500;

/** How a contributor asked to be shown on a Fundraiser. */
export const giftFundraiserShowAsValues = ["first_name", "friend"] as const;
export type GiftFundraiserShowAs = (typeof giftFundraiserShowAsValues)[number];

const SLUG_BASE_MAX = 40;

/** The readable part of a Fundraiser's slug; the caller adds a random tail. */
export function fundraiserSlugBase(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_BASE_MAX)
    .replace(/-+$/, "");
  return base || "fundraiser";
}

/** The public status, or null while the Fundraiser is not approved. */
export function publicFundraiserStatus(
  status: GiftFundraiserStatus
): "closed" | "live" | null {
  return status === "live" || status === "closed" ? status : null;
}

export interface FundraiserContributor {
  name: string;
  wishes: number;
}

/**
 * Contributors as a Fundraiser page shows them: a first name only when the
 * donor chose it, the count of Wishes still funded, never an amount. One
 * entry per Basket, the largest first.
 */
export function buildFundraiserContributors(
  baskets: readonly {
    donorName: string;
    showAs: GiftFundraiserShowAs | null;
    wishes: number;
  }[]
): FundraiserContributor[] {
  return baskets
    .filter((basket) => basket.wishes > 0)
    .map((basket) => ({
      name:
        basket.showAs === "first_name"
          ? giftSignOff("first_name", basket.donorName, null)
          : "A friend",
      wishes: basket.wishes,
    }))
    .sort((a, b) => b.wishes - a.wishes || a.name.localeCompare(b.name));
}

/** `GET fundraisers/:slug`, as the website's Fundraiser page reads it. */
export interface PublicFundraiser {
  company: { logoUrl: string | null; name: string } | null;
  contributors: FundraiserContributor[];
  funded: number;
  goal: number;
  slug: string;
  status: "closed" | "live";
  story: string;
  title: string;
}

/** `GET fundraisers/manage/:token`: the organiser's view. No emails, phones or amounts. */
export interface ManagedFundraiser {
  contributors: FundraiserContributor[];
  funded: number;
  goal: number;
  pendingEdit: { story: string; title: string } | null;
  slug: string;
  status: GiftFundraiserStatus;
  story: string;
  title: string;
}
