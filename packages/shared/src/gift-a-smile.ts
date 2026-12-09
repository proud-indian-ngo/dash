/**
 * Gift a Smile wishlist: states, labels and the rules both the dashboard and
 * the server apply. See docs/architecture/gift-a-smile.md.
 */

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

/** The same child twice: full name and centre, ignoring case and spacing. */
export function wishChildKey(fullName: string, centre: string): string {
  const fold = (value: string) =>
    value.trim().replace(/\s+/g, " ").toLowerCase();
  return `${fold(fullName)}|${fold(centre)}`;
}

const IMPORT_COLUMNS = [
  { aliases: ["child name", "name", "full name"], key: "fullName" },
  { aliases: ["first name"], key: "firstName", optional: true },
  { aliases: ["age"], key: "age" },
  { aliases: ["neighbourhood", "neighborhood", "area"], key: "neighbourhood" },
  { aliases: ["centre", "center"], key: "centre" },
  { aliases: ["gender"], key: "gender" },
  { aliases: ["class", "grade"], key: "className" },
  { aliases: ["item", "wish", "gift"], key: "item" },
] as const;

type ImportColumnKey = (typeof IMPORT_COLUMNS)[number]["key"];

const IMPORT_COLUMN_LABELS: Record<ImportColumnKey, string> = {
  age: "Age",
  centre: "Centre",
  className: "Class",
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
  | { kind: "invalid_age" }
  | { kind: "odd_age" }
  | { kind: "unknown_item" }
  | { kind: "unreadable" };

export function wishImportIssueLabel(issue: WishImportIssue): string {
  switch (issue.kind) {
    case "missing_field": {
      return `${issue.field} is missing`;
    }
    case "duplicate_child": {
      return "Same child as another row or a Wish already on the list";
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
    default: {
      return "The row could not be read as CSV";
    }
  }
}

/** An odd age is worth a look but the row still imports. */
export const isBlockingWishImportIssue = (issue: WishImportIssue): boolean =>
  issue.kind !== "odd_age";

export interface WishImportRow {
  age: number | null;
  centre: string;
  className: string;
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
  existingChildren: readonly { centre: string; fullName: string }[];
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
  const seenChildren = new Set(
    input.existingChildren.map((child) =>
      wishChildKey(child.fullName, child.centre)
    )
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
      if (ageCell !== "" && age === null) {
        issues.push({ kind: "invalid_age" });
      } else if (age !== null && (age < WISH_AGE_MIN || age > WISH_AGE_MAX)) {
        issues.push({ kind: "odd_age" });
      }
      if (fullName !== "" && centre !== "") {
        const key = wishChildKey(fullName, centre);
        if (seenChildren.has(key)) {
          issues.push({ kind: "duplicate_child" });
        } else {
          seenChildren.add(key);
        }
      }
    }

    return {
      age,
      centre,
      className: cell("className"),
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
  slug: string;
  status: GiftCampaignStatus;
  title: string;
}

/** A Wish as the public API reads it: no child, no internal id. */
export interface PublicGiftWishSource {
  age: number;
  item: string;
  neighbourhood: string;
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
      results: null,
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
