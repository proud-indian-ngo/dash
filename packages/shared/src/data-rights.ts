import z from "zod";

/**
 * Requests people make about their data under the DPDP Act (s.11 to 14).
 * Self-service actions in the dashboard log themselves as done; requests
 * that arrive by email are logged by hand and answered from the log.
 */
export const dataRightsKindValues = [
  "access",
  "correction",
  "erasure",
  "withdrawal",
  "nomination",
  "grievance",
] as const;
export type DataRightsKind = (typeof dataRightsKindValues)[number];

export const DATA_RIGHTS_KIND_LABELS: Record<DataRightsKind, string> = {
  access: "See their data",
  correction: "Correct their data",
  erasure: "Delete their data",
  grievance: "Complaint",
  nomination: "Nominate someone",
  withdrawal: "Withdraw consent",
};

export const dataRightsChannelValues = ["dashboard", "email", "other"] as const;
export type DataRightsChannel = (typeof dataRightsChannelValues)[number];

export const DATA_RIGHTS_CHANNEL_LABELS: Record<DataRightsChannel, string> = {
  dashboard: "Dashboard",
  email: "Email",
  other: "Other",
};

export const dataRightsStatusValues = ["open", "done", "refused"] as const;
export type DataRightsStatus = (typeof dataRightsStatusValues)[number];

export const DATA_RIGHTS_STATUS_LABELS: Record<DataRightsStatus, string> = {
  done: "Done",
  open: "Open",
  refused: "Refused",
};

/**
 * We aim to answer within 30 days; Rule 14(3) allows at most 90, and that
 * maximum is what the privacy policy publishes.
 */
export const DATA_RIGHTS_TARGET_DAYS = 30;

export const DATA_RIGHTS_TEXT_MAX = 2000;

/**
 * Who else handles volunteers' data on our behalf, for access requests
 * (s.11(1)(b)). Keep it in step with the privacy policy's list.
 */
export const DATA_RECIPIENTS = [
  {
    name: "Our server host in Germany",
    what: "Everything in the dashboard: it runs the database and the app.",
  },
  {
    name: "Cloudflare R2",
    what: "Files you upload, such as receipts, photos and your profile picture.",
  },
  {
    name: "Resend",
    what: "Your email address and the emails we send you.",
  },
  {
    name: "Meta (WhatsApp)",
    what: "Your phone number and the messages we send you, and the groups you agreed to join.",
  },
  {
    name: "PostHog, in the US",
    what: "The pages you visit, and where you click and scroll on them, only if you agreed to share usage statistics.",
  },
] as const;

/** A nominee (s.14): someone to use these rights if the person can't. */
export const nomineeSchema = z.object({
  contact: z.string().trim().min(1, "Add their email or phone").max(200),
  name: z.string().trim().min(1, "Add their name").max(200),
  relationship: z
    .string()
    .trim()
    .min(1, "Say how they're related to you")
    .max(100),
});
