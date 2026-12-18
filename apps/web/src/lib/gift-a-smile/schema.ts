import type {
  GiftCampaignStatus,
  WishState,
} from "@pi-dash/shared/gift-a-smile";
import { MAX_AMOUNT_PAISE } from "@pi-dash/shared/money";
import z from "zod";

import { MAX_IMPORT_FILE_BYTES } from "@/lib/income-import/fields";

/** Inputs and views shared by the Gift a Smile screens and server functions. */

const text = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required`).max(max);

export const campaignInputSchema = z
  .object({
    closesAt: z.number().int(),
    handoverDates: z
      .array(z.iso.date())
      .max(10, "At most 10 handover days")
      .refine((days) => new Set(days).size === days.length, {
        message: "A handover day is listed twice",
      }),
    id: z.uuid(),
    mode: z.enum(["create", "update"]),
    opensAt: z.number().int(),
    /** The programme Wish donations are earmarked for, if any. */
    programmeId: z.uuid().nullable(),
    slug: z
      .string()
      .trim()
      .regex(
        /^[a-z0-9][a-z0-9-]{0,39}$/,
        "Use lower-case letters, digits and hyphens"
      ),
    title: text("Title", 120),
  })
  .refine((value) => value.closesAt > value.opensAt, {
    message: "The wishlist must close after it opens",
    path: ["closesAt"],
  });
export type CampaignInput = z.infer<typeof campaignInputSchema>;

export const itemInputSchema = z.object({
  campaignId: z.uuid(),
  id: z.uuid(),
  name: text("Item", 80),
  pricePaise: z
    .number()
    .int()
    .min(100, "Price must be at least ₹1")
    .max(MAX_AMOUNT_PAISE)
    // The public feed gives prices in whole rupees.
    .refine((paise) => paise % 100 === 0, "Use whole rupees"),
});
export type ItemInput = z.infer<typeof itemInputSchema>;

export const wishInputSchema = z.object({
  age: z.number().int().min(0).max(120),
  campaignId: z.uuid(),
  centre: text("Centre", 120),
  className: z.string().trim().max(40),
  firstName: text("First name", 80),
  fullName: text("Child name", 160),
  gender: text("Gender", 40),
  id: z.uuid(),
  itemId: z.uuid(),
  mode: z.enum(["create", "update"]),
  neighbourhood: text("Neighbourhood", 120),
  /** Set when a Wish identical to one on the list is another child, such as a twin. */
  sameAsListed: z.boolean().optional(),
});
export type WishInput = z.infer<typeof wishInputSchema>;

/** Refuses a Wish identical to one on the list until the form says it is another child. */
export const SAME_AS_LISTED =
  "A Wish with this name, centre, class, gender, age and Item is already on the list";

export const wishImportInputSchema = z.object({
  campaignId: z.uuid(),
  // A string's length counts UTF-16 units, so this is a ceiling, not the exact byte limit.
  csv: z.string().min(1).max(MAX_IMPORT_FILE_BYTES),
});

export interface GiftItemView {
  id: string;
  name: string;
  pricePaise: number;
  /** Wishes on the list for this Item, withdrawn ones left out. */
  wishCount: number;
}

export interface GiftCampaignView {
  closesAt: number;
  /** When the delivery note went to donors; it goes once. */
  deliveryNoteSentAt: number | null;
  handoverDates: string[];
  photosUrl: string | null;
  programmeId: string | null;
  /** Uploaded handover photos; the website shows the approved ones. */
  photos: { alt: string; approved: boolean; id: string; url: string }[];
  resultsPublishedAt: number | null;
  id: string;
  items: GiftItemView[];
  opensAt: number;
  slug: string;
  status: GiftCampaignStatus;
  title: string;
  /** Wishes on the list by state, withdrawn ones left out. */
  wishCounts: Record<WishState, number>;
}

export interface GiftWishRow {
  age: number;
  centre: string;
  className: string;
  firstName: string;
  fullName: string;
  gender: string;
  id: string;
  item: string;
  neighbourhood: string;
  /** Whether a donor's payment is on the Wish, so finance can refund it. */
  paidByDonor: boolean;
  pricePaise: number;
  publicId: string;
  state: WishState;
  withdrawn: boolean;
}
