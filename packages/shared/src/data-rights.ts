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
