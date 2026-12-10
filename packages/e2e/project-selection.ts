/**
 * Specs that make an Edition live. The database allows one live Edition, so
 * each declares the `single-live-edition` lock and no two of them run at
 * once. They run in `unoriented_volunteer`, whose storage state their
 * default `request` expects.
 */
export const singleLiveEditionSpecs = [
  "kalakriti/awards.spec.ts",
  "kalakriti/golive.spec.ts",
  "kalakriti/operations-person-qr.spec.ts",
  "kalakriti/event-day-transport.spec.ts",
  "kalakriti/event-day-stations.spec.ts",
  "kalakriti/guests-judges.spec.ts",
  "kalakriti/food-entry-scopes.spec.ts",
  "kalakriti/table-sizing.spec.ts",
  "kalakriti/public-schedule.spec.ts",
  "kalakriti/release-database-races.spec.ts",
  "kalakriti/results.spec.ts",
  "kalakriti/role-dashboard.spec.ts",
] as const;

// Add a file only when every test in it is gated to the same role.
export const roleOnlySpecs = {
  super_admin: [
    "authorization/financial-create-security.spec.ts",
    "events/attendance-joins-team.spec.ts",
    "events/event-create.spec.ts",
    "events/event-programme.spec.ts",
    "settings/cost-centres.spec.ts",
    "settings/programmes.spec.ts",
    "settings/projects.spec.ts",
    "settings/org-accounts.spec.ts",
    "settings/funds-and-account-heads.spec.ts",
    "governance/policies.spec.ts",
    "events/event-photo-caption.spec.ts",
    "income/import.spec.ts",
    "income/give-do-import.spec.ts",
    "income/razorpay.spec.ts",
    "events/event-duplicate.spec.ts",
    "events/event-edit-cancel.spec.ts",
    "events/event-expenses.spec.ts",
    "events/event-interest-approval.spec.ts",
    "events/event-updates.spec.ts",
    "events/public-events-filters.spec.ts",
    "events/recurring-events.spec.ts",
    "events/rsvp-poll-lead-time.spec.ts",
    "kalakriti/center-registration-controls.spec.ts",
    "kalakriti/center-transport.spec.ts",
    "kalakriti/edition-creation.spec.ts",
    "kalakriti/eligibility-configuration.spec.ts",
    "kalakriti/guardian-invite.spec.ts",
    "kalakriti/guardian-lifecycle-concurrency.spec.ts",
    "kalakriti/inventory.spec.ts",
    "kalakriti/lifecycle-readiness.spec.ts",
    "kalakriti/navigation-preloading.spec.ts",
    "kalakriti/person-qr.spec.ts",
    "kalakriti/registration-release-authorization.spec.ts",
    "kalakriti/student-registration.spec.ts",
    "kalakriti/volunteer-assignment.spec.ts",
    "reimbursements/cash-voucher.spec.ts",
    "reimbursements/payee-encryption.spec.ts",
    "reimbursements/reimbursement-unhappy-paths.spec.ts",
    "settings/expense-categories.spec.ts",
    "settings/notification-preferences.spec.ts",
    "settings/whatsapp-groups.spec.ts",
    "teams/team-create.spec.ts",
    "users/create-user-unhappy-paths.spec.ts",
    "users/users-navigation-cache.spec.ts",
    "vendors/vendor-approval.spec.ts",
    "vendors/vendor-payment-unhappy-paths.spec.ts",
    "vendors/vendor-unhappy-paths.spec.ts",
    "authorization/export-ssr.spec.ts",
    "events/event-photo-approval.spec.ts",
    "events/series-first-session.spec.ts",
    "income/contributions.spec.ts",
    "income/bank-statements.spec.ts",
    "income/give-do-payout.spec.ts",
    "jobs/jobs-dashboard.spec.ts",
    "analytics/analytics-dashboard.spec.ts",
    "scheduled-messages/scheduled-message-crud.spec.ts",
    "scheduled-messages/scheduled-message-delivery.spec.ts",
    "jobs/event-jobs.spec.ts",
    "reimbursements/reimbursement-stats.spec.ts",
    "reimbursements/reimbursement-programme.spec.ts",
    "reimbursements/reimbursements-group.spec.ts",
    "sidebar/mobile-tab-bar.spec.ts",
    "sidebar/not-found.spec.ts",
    "teams/team-events-programme.spec.ts",
    "users/responsive-action-menu.spec.ts",
    "vendors/vendor-payment-programme.spec.ts",
    "privacy/data-requests.spec.ts",
    "privacy/retention.spec.ts",
  ],
  admin: [
    "roles/admin-flows.spec.ts",
    "social/social-page.spec.ts",
    "kalakriti/id-card-download.spec.ts",
    "reimbursements/requester-contact.spec.ts",
    "gift-a-smile/wishlist-admin.spec.ts",
    "gift-a-smile/public-api.spec.ts",
    "gift-a-smile/checkout.spec.ts",
    "gift-a-smile/fulfilment.spec.ts",
    "gift-a-smile/fundraisers.spec.ts",
  ],
  finance_admin: [
    "gift-a-smile/attention.spec.ts",
    "gift-a-smile/companies.spec.ts",
    "reimbursements/claim-for-others.spec.ts",
    "reimbursements/lead-approval.spec.ts",
    "income/receipts.spec.ts",
    "vendors/vendor-payment-approval.spec.ts",
  ],
  volunteer: [
    "authorization/feedback-ownership.spec.ts",
    "authorization/api-authorization-expanded.spec.ts",
    "events/event-interest-unhappy-paths.spec.ts",
    "events/social-recap.spec.ts",
    "kalakriti/entry-music-edit.spec.ts",
    "reimbursements/signed-voucher.spec.ts",
    "dashboard/tip-strip.spec.ts",
    "events/event-interest-session.spec.ts",
    "reimbursements/payee-signature.spec.ts",
    "reimbursements/reimbursement-create.spec.ts",
    "reimbursements/bank-account-selection.spec.ts",
    "privacy/download-my-data.spec.ts",
    "privacy/nominee.spec.ts",
  ],
  unoriented_volunteer: [
    "roles/unoriented-volunteer-flows.spec.ts",
    "settings/bank-accounts.spec.ts",
    ...singleLiveEditionSpecs,
  ],
} as const;

type RoleProject = keyof typeof roleOnlySpecs;

const specPattern = (file: string) =>
  new RegExp(`/${file.replaceAll(".", "\\.")}$`);

/**
 * Specs that change state every other spec relies on, such as a second
 * active cost centre (every event and request form then asks for a city)
 * or a closed financial year (its imports and line actions are refused),
 * or a policy version in force (everyone it is for must accept it first),
 * or a recorded donations filing (it freezes every ready gift of the year).
 * They run in the `exclusive_last` project, setup's teardown: after every
 * other project, with one worker.
 */
const exclusiveLastSpecs = [
  "settings/cost-centre-activation.spec.ts",
  "finance/utilisation-certificate-csr1.spec.ts",
  "finance/books-year-close.spec.ts",
  "governance/policy-gate.spec.ts",
  "governance/safeguarding-gate.spec.ts",
  "income/donation-filings.spec.ts",
];

export const exclusiveLastPatterns = exclusiveLastSpecs.map(specPattern);

export function testIgnoreForRole(
  role: RoleProject,
  existing: RegExp[]
): RegExp[] {
  return [
    ...existing,
    ...exclusiveLastPatterns,
    ...Object.entries(roleOnlySpecs).flatMap(([owner, files]) =>
      owner === role ? [] : files.map(specPattern)
    ),
  ];
}
