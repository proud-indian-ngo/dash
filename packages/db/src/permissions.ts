export const PERMISSIONS = [
  // ── Reimbursements & Payments ──
  {
    category: "reimbursements",
    description: "Submit reimbursements, advance payments, vendor payments",
    id: "requests.create",
    name: "Create Reimbursements",
  },
  {
    category: "reimbursements",
    description:
      "Raise a reimbursement on someone else's behalf, paid to one of their saved bank accounts, and change who a reimbursement belongs to",
    id: "requests.create_for_others",
    name: "Claim for Others",
  },
  {
    category: "reimbursements",
    description: "See your own submitted reimbursements and payments",
    id: "requests.view_own",
    name: "View Own Reimbursements",
  },
  {
    category: "reimbursements",
    description: "See all users' reimbursements and payments",
    id: "requests.view_all",
    name: "View All Reimbursements",
  },
  {
    category: "reimbursements",
    description: "Edit your own pending reimbursements",
    id: "requests.edit_own",
    name: "Edit Own Reimbursements",
  },
  {
    category: "reimbursements",
    description: "Edit any user's pending reimbursements",
    id: "requests.edit_all",
    name: "Edit All Reimbursements",
  },
  {
    category: "reimbursements",
    description:
      "Edit any user's reimbursements, advance payments, and vendor payments regardless of status",
    id: "requests.edit_all_statuses",
    name: "Edit All Reimbursement Statuses",
  },
  {
    category: "reimbursements",
    description: "Delete your own pending reimbursements",
    id: "requests.delete_own",
    name: "Delete Own Reimbursements",
  },
  {
    category: "reimbursements",
    description: "Delete any user's reimbursements",
    id: "requests.delete_all",
    name: "Delete All Reimbursements",
  },
  {
    category: "reimbursements",
    description: "Approve or reject pending reimbursements and payments",
    id: "requests.approve",
    name: "Approve/Reject Reimbursements",
  },
  {
    category: "reimbursements",
    description:
      "Void a reimbursement, vendor payment request or payment that is in the books, with a reason; the books reverse it on the void day",
    id: "requests.void",
    name: "Void Requests",
  },
  {
    category: "reimbursements",
    description: "Record payment transactions against approved vendor payments",
    id: "requests.record_payment",
    name: "Record Payments",
  },
  {
    category: "reimbursements",
    description: "Export reimbursement and payment data to CSV",
    id: "requests.export",
    name: "Export Reimbursements",
  },

  // ── Vendors ──
  {
    category: "vendors",
    description: "Submit new vendors (pending approval)",
    id: "vendors.create",
    name: "Create Vendors",
  },
  {
    category: "vendors",
    description: "See approved vendors list",
    id: "vendors.view_approved",
    name: "View Approved Vendors",
  },
  {
    category: "vendors",
    description: "See all vendors including pending",
    id: "vendors.view_all",
    name: "View All Vendors",
  },
  {
    category: "vendors",
    description: "Edit vendor details",
    id: "vendors.edit",
    name: "Edit Vendors",
  },
  {
    category: "vendors",
    description: "Delete vendors (blocked if has payments)",
    id: "vendors.delete",
    name: "Delete Vendors",
  },
  {
    category: "vendors",
    description: "Approve or unapprove vendors",
    id: "vendors.approve",
    name: "Approve/Unapprove Vendors",
  },

  // ── Users ──
  {
    category: "users",
    description: "View the user directory and contact details",
    id: "users.view",
    name: "View Users",
  },
  {
    category: "users",
    description:
      "Access the Users admin page (view personal details, stats, filters)",
    id: "users.manage",
    name: "Manage Users",
  },
  {
    category: "users",
    description: "Create new user accounts",
    id: "users.create",
    name: "Create Users",
  },
  {
    category: "users",
    description: "Edit user profiles, assign roles",
    id: "users.edit",
    name: "Edit Users",
  },
  {
    category: "users",
    description: "Delete user accounts",
    id: "users.delete",
    name: "Delete Users",
  },
  {
    category: "users",
    description: "Ban or unban user accounts",
    id: "users.ban",
    name: "Ban/Unban Users",
  },
  {
    category: "users",
    description: "Reset user passwords",
    id: "users.set_password",
    name: "Set User Passwords",
  },
  {
    category: "users",
    description:
      "Reset someone's two-factor authentication after they lose their phone",
    id: "users.reset_two_factor",
    name: "Reset Two-Factor",
  },

  // ── Teams ──
  {
    category: "teams",
    description: "See teams you belong to",
    id: "teams.view_own",
    name: "View Own Teams",
  },
  {
    category: "teams",
    description: "See all teams",
    id: "teams.view_all",
    name: "View All Teams",
  },
  {
    category: "teams",
    description: "Create new teams",
    id: "teams.create",
    name: "Create Teams",
  },
  {
    category: "teams",
    description: "Edit team details",
    id: "teams.edit",
    name: "Edit Teams",
  },
  {
    category: "teams",
    description: "Delete teams (cascades members)",
    id: "teams.delete",
    name: "Delete Teams",
  },
  {
    category: "teams",
    description:
      "Add/remove members, set roles (also granted to team leads for their team)",
    id: "teams.manage_members",
    name: "Manage Team Members",
  },

  // ── Events ──
  {
    category: "events",
    description: "See events you're a member of + public events",
    id: "events.view_own",
    name: "View Own Events",
  },
  {
    category: "events",
    description: "See all events across all teams",
    id: "events.view_all",
    name: "View All Events",
  },
  {
    category: "events",
    description: "Create team events (also granted to team leads)",
    id: "events.create",
    name: "Create Events",
  },
  {
    category: "events",
    description:
      "Create events with a start time in the past (also granted to team leads)",
    id: "events.create_backdated",
    name: "Create Backdated Events",
  },
  {
    category: "events",
    description: "Edit event details (also granted to team leads)",
    id: "events.edit",
    name: "Edit Events",
  },
  {
    category: "events",
    description: "Cancel events (also granted to team leads)",
    id: "events.cancel",
    name: "Cancel Events",
  },
  {
    category: "events",
    description: "Add/remove event members (also granted to team leads)",
    id: "events.manage_members",
    name: "Manage Event Members",
  },
  {
    category: "events",
    description: "Approve/reject event photos (also granted to team leads)",
    id: "events.manage_photos",
    name: "Manage Photos",
  },
  {
    category: "events",
    description:
      "Approve/reject volunteer interest in events (also granted to team leads)",
    id: "events.manage_interest",
    name: "Manage Interest",
  },
  {
    category: "events",
    description:
      "Mark attendance for event members (also granted to team leads)",
    id: "events.manage_attendance",
    name: "Manage Attendance",
  },
  {
    category: "events",
    description:
      "View anonymous feedback responses (also granted to team leads)",
    id: "events.manage_feedback",
    name: "Manage Feedback",
  },

  // ── Event Updates ──
  {
    category: "events",
    description: "Post updates to events (also granted to team leads)",
    id: "event_updates.create",
    name: "Create Event Updates",
  },
  {
    category: "events",
    description: "Edit your own event updates",
    id: "event_updates.edit_own",
    name: "Edit Own Updates",
  },
  {
    category: "events",
    description: "Edit any user's event updates",
    id: "event_updates.edit_all",
    name: "Edit All Updates",
  },
  {
    category: "events",
    description: "Delete your own event updates",
    id: "event_updates.delete_own",
    name: "Delete Own Updates",
  },
  {
    category: "events",
    description: "Delete any user's event updates",
    id: "event_updates.delete_all",
    name: "Delete All Updates",
  },
  {
    category: "events",
    description:
      "Approve or reject pending event updates (also granted to team leads)",
    id: "event_updates.approve",
    name: "Approve/Reject Updates",
  },

  // ── Messages ──
  {
    category: "messages",
    description: "Create, edit, and manage scheduled WhatsApp messages",
    id: "messages.schedule",
    name: "Schedule WhatsApp Messages",
  },

  // ── Settings ──
  {
    category: "settings",
    description: "CRUD expense categories",
    id: "settings.expense_categories",
    name: "Expense Categories",
  },
  {
    category: "settings",
    description: "CRUD WhatsApp groups",
    id: "settings.whatsapp_groups",
    name: "WhatsApp Groups",
  },
  {
    category: "settings",
    description: "Manage app configuration",
    id: "settings.app_config",
    name: "App Config",
  },
  {
    category: "settings",
    description: "CRUD roles and assign permissions",
    id: "settings.roles",
    name: "Manage Roles",
  },
  {
    category: "settings",
    description: "Choose which roles must use two-factor authentication",
    id: "settings.role_two_factor",
    name: "Require Two-Factor for Roles",
  },

  // ── Social ──
  {
    category: "social",
    description:
      "Manage social posts: pause the pipeline, drop queued posts, change social settings",
    id: "social.manage",
    name: "Manage Social Posts",
  },

  // ── Jobs ──
  {
    category: "jobs",
    description:
      "View and manage background job queue (cancel, retry, schedule)",
    id: "jobs.manage",
    name: "Manage Jobs",
  },

  // ── System ──
  {
    category: "system",
    description:
      "Receive system-level alerts (e.g., non-team-member RSVP votes, WhatsApp scan results)",
    id: "system.alerts",
    name: "System Alerts",
  },

  // ── Kalakriti ──
  {
    category: "kalakriti",
    description: "Access Kalakriti editions assigned to the current user",
    id: "kalakriti.view",
    name: "View Kalakriti",
  },
  {
    category: "kalakriti",
    description: "Create editions and administer Kalakriti configuration",
    id: "kalakriti.admin",
    name: "Administer Kalakriti",
  },

  // ── Bank Accounts (user-scoped) ──
  {
    category: "bank_accounts",
    description: "Create/delete/set default on your own bank accounts",
    id: "bank_accounts.manage_own",
    name: "Manage Own Bank Accounts",
  },
  {
    category: "system",
    description: "View the immutable user action audit ledger",
    id: "audit_log.view",
    name: "View Audit Log",
  },
  {
    category: "system",
    description:
      "See how each notification reached each person, including the text of inbox and WhatsApp messages",
    id: "notifications.view_delivery",
    name: "View Notification Delivery",
  },
  {
    category: "system",
    description:
      "Log people's requests about their data (see, correct, delete, complain) and record how each was answered",
    id: "privacy.requests",
    name: "Manage Data Requests",
  },

  // ── Finance ──
  {
    category: "finance",
    description:
      "See programmes, projects, funds, account heads, cost centres and fiscal periods",
    id: "finance.view",
    name: "View Finance Setup",
  },
  {
    category: "finance",
    description:
      "Manage programmes, projects, funds, account heads, cost centres, organisation accounts and fiscal periods",
    id: "finance.manage",
    name: "Manage Finance Setup",
  },
  {
    category: "finance",
    description:
      "Reveal finance-private values such as donor ID numbers and bank account numbers",
    id: "finance.view_sensitive",
    name: "View Sensitive Finance Data",
  },
  {
    category: "finance",
    description:
      "Enter and post the CA-confirmed opening balances, and reverse them for a correction",
    id: "finance.post_opening",
    name: "Post Opening Balances",
  },
  {
    category: "finance",
    description: "Close a financial year so nothing more posts into it",
    id: "finance.close_year",
    name: "Close Financial Year",
  },
  {
    category: "finance",
    description: "Reopen a closed financial year, with a reason",
    id: "finance.reopen_year",
    name: "Reopen Financial Year",
  },
  {
    category: "finance",
    description:
      "Record manual adjustments to the books, with a mandatory reason",
    id: "finance.adjust",
    name: "Adjust the Books",
  },
  {
    category: "finance",
    description:
      "Post income records waiting for the books, from Books → Post pending",
    id: "finance.post_pending",
    name: "Post Pending Records",
  },

  // ── Donors ──
  {
    category: "donors",
    description: "See the donor and sponsor directory",
    id: "donors.view",
    name: "View Donors",
  },
  {
    category: "donors",
    description:
      "Create and edit donors and sponsors, including their contact, ID and bank details",
    id: "donors.manage",
    name: "Manage Donors",
  },
  {
    category: "donors",
    description:
      "Issue, void, download and email donation receipts for direct gifts; the PDF carries the donor's full ID number",
    id: "donors.receipt",
    name: "Issue Donation Receipts",
  },

  // ── Gift a Smile ──
  {
    category: "gift_a_smile",
    description:
      "Run the Gift a Smile wishlist as a coordinator: the Campaign, the import, and Wishes with the children's names. Refunds need their own permission, and donors' PAN and address stay with finance",
    id: "gift_a_smile.manage",
    name: "Coordinate Gift a Smile",
  },
  {
    category: "gift_a_smile",
    description:
      "Refund Gift a Smile payments through Razorpay: a listed payment, a failed automatic refund, or one Wish of a paid Basket",
    id: "gift_a_smile.refund",
    name: "Refund Gift a Smile Payments",
  },

  // ── Governance ──
  {
    category: "governance",
    description:
      "See the trustee register, the deed's rules, the trust's registrations and the governance documents vault",
    id: "governance.view",
    name: "View Governance",
  },
  {
    category: "governance",
    description:
      "Keep the trustee register, upload governance documents and record the trust's registrations",
    id: "governance.manage",
    name: "Manage Governance",
  },
  {
    category: "governance",
    description:
      "Reveal a trustee's full PAN and Aadhaar reference; every reveal is audited",
    id: "governance.kyc.view",
    name: "View Trustee KYC",
  },
] as const;

export type PermissionId = (typeof PERMISSIONS)[number]["id"];

export const PERMISSION_IDS = new Set<string>(PERMISSIONS.map((p) => p.id));

export const SYSTEM_ONLY_PERMISSION_IDS: readonly PermissionId[] = [
  "requests.export",
  "settings.role_two_factor",
  "users.reset_two_factor",
];
const systemOnlyPermissionIds = new Set<PermissionId>(
  SYSTEM_ONLY_PERMISSION_IDS
);

export function isAssignablePermissionId(id: string): id is PermissionId {
  return (
    PERMISSION_IDS.has(id) && !systemOnlyPermissionIds.has(id as PermissionId)
  );
}

/** Baseline permissions granted to the oriented volunteer role */
export const VOLUNTEER_BASELINE_PERMISSIONS: readonly PermissionId[] = [
  "requests.create",
  "requests.view_own",
  "requests.edit_own",
  "requests.delete_own",
  "requests.record_payment",
  "vendors.create",
  "teams.view_own",
  "events.view_own",
  "kalakriti.view",
  "event_updates.edit_own",
  "event_updates.delete_own",
  "bank_accounts.manage_own",
];

/** Minimal permissions for unoriented volunteers (pre-orientation signup default) */
export const UNORIENTED_VOLUNTEER_PERMISSIONS: readonly PermissionId[] = [
  "events.view_own",
  "bank_accounts.manage_own",
];

/** External users only enter Kalakriti through an active Edition membership. */
export const EXTERNAL_USER_PERMISSIONS: readonly PermissionId[] = [
  "kalakriti.view",
];

/** Role IDs that are immutable system roles (permissions managed in code, not editable via UI) */
export const ADMIN_TIER_ROLES = new Set([
  "super_admin",
  "admin",
  "finance_admin",
]);

/** Always requires two-factor; its switch in Settings > Roles is locked on. */
export const ALWAYS_TWO_FACTOR_ROLE = "super_admin";

/** Roles assigned only by their owning domain workflow, never generic user admin. */
export const TECHNICAL_ROLE_IDS = new Set(["external_user"]);

const adminExcluded = new Set<PermissionId>([
  "privacy.requests",
  "audit_log.view",
  "requests.approve",
  "requests.create_for_others",
  "requests.edit_all_statuses",
  "requests.void",
  "vendors.approve",
  "users.create",
  "users.edit",
  "users.delete",
  "users.ban",
  "users.set_password",
  "settings.app_config",
  "settings.roles",
  "settings.expense_categories",
  "settings.whatsapp_groups",
  "finance.manage",
  "finance.view_sensitive",
  "finance.post_opening",
  "finance.close_year",
  "finance.reopen_year",
  "finance.adjust",
  "finance.post_pending",
  "donors.manage",
  "donors.receipt",
  "governance.kyc.view",
  "jobs.manage",
  "system.alerts",
]);

const financeAdminExcluded = new Set<PermissionId>([
  "privacy.requests",
  "audit_log.view",
  "notifications.view_delivery",
  "social.manage",
  "requests.edit_all_statuses",
  "users.create",
  "users.edit",
  "users.delete",
  "users.ban",
  "users.set_password",
  "settings.app_config",
  "settings.roles",
  "settings.whatsapp_groups",
  "governance.kyc.view",
  "jobs.manage",
  "system.alerts",
]);

/** Permissions for the admin role — all except finance approvals, user CRUD, app settings, and jobs */
export const ADMIN_PERMISSIONS: readonly PermissionId[] = PERMISSIONS.map(
  (p) => p.id
).filter((id) => !(adminExcluded.has(id) || systemOnlyPermissionIds.has(id)));

/** Permissions for the finance_admin role — all except user CRUD, app settings, social posts, jobs and trustee KYC. It runs governance too: the Managing Trustee holds it and owns the tax filings. */
export const FINANCE_ADMIN_PERMISSIONS: readonly PermissionId[] =
  PERMISSIONS.map((p) => p.id).filter(
    (id) => !(financeAdminExcluded.has(id) || systemOnlyPermissionIds.has(id))
  );
