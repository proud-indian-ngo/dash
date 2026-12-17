/**
 * How long personal data is kept (the trust's retention schedule, DPDP
 * s.8(7)). Logs are kept the year Rule 8(3) requires, plus a month's margin.
 */
export const LOG_RETENTION_MONTHS = 13;

/** Data requests are proof we answered them; kept 3 years after closing. */
export const DATA_REQUEST_RETENTION_YEARS = 3;

/**
 * Gift a Smile children's names, centre, class and gender, donors' words and
 * contact details, and Fundraiser organisers' contact details, are deleted
 * this long after the Campaign's last handover day. The receipt does not need
 * them: the donor's record holds what it does, and payment and receipt records
 * keep the tax retention.
 */
export const GIFT_PERSONAL_DATA_RETENTION_DAYS = 90;

/** Volunteers who haven't signed in for this long are warned, then erased. */
export const INACTIVE_ACCOUNT_YEARS = 3;
export const INACTIVITY_WARNING_DAYS = 30;

/**
 * Audit actions on money and on the trust's governance records: they stay
 * whole with those records. The action's first segment, before the dot,
 * names the area. Every other entry loses its actor's name after
 * LOG_RETENTION_MONTHS.
 */
export const RECORD_AUDIT_AREAS = [
  // Money
  "accountHead",
  "advancePayment",
  "bankAccount",
  "books",
  "budget",
  "contribution",
  "contribution_receipt",
  "costCentre",
  "donation_certificate",
  "donation_filing",
  "donations_return",
  "donor",
  "expenseCategory",
  "fund",
  "gift_a_smile",
  "grant",
  "import_batch",
  "orgAccount",
  "otherIncome",
  "party",
  "payout",
  "programme",
  "project",
  "razorpay",
  "razorpay_settings",
  "receipts",
  "reimbursement",
  "statement_line",
  "utilisation_certificate",
  "vendor",
  "vendorPayment",
  "vendorPaymentTransaction",
  // Governance
  "agendaItem",
  "agendaVote",
  "circular",
  "complianceItem",
  "complianceTemplate",
  "deedVersion",
  "dsc",
  "governance",
  "governanceDocument",
  "meeting",
  "meetingAttendance",
  "organisationRegistration",
  "policy",
  "policyAcknowledgement",
  "resolution",
  "signing",
  "trustee",
  "trusteeOffice",
  "trusteeTerm",
  "vote",
] as const;

/** What an audit entry's actor reads as once their name is removed. */
export const PSEUDONYMISED_ACTOR = "Name removed";
