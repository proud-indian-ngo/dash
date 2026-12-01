import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  date,
  index,
  integer,
  bigint,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";
import { expenseCategory } from "./expense-category";
import { costCentre, programme, project } from "./finance-dimensions";
import { jsonb } from "./jsonb";
import {
  attachmentTypeEnum,
  expenseChargedToEnum,
  historyActionEnum,
} from "./shared";
import { teamEvent } from "./team-event";

// Reimbursement-specific enums
const reimbursementStatusValues = ["pending", "approved", "rejected"] as const;

export type ReimbursementStatus = (typeof reimbursementStatusValues)[number];

export const reimbursementStatusEnum = pgEnum(
  "reimbursement_status",
  reimbursementStatusValues
);

/**
 * What a reimbursement file is. Only receipts the claimant or creator
 * attached reach the programme lead ("Approval policy"); payment proof,
 * cash vouchers, signed vouchers and payee signatures never do.
 */
export const reimbursementAttachmentPurposeValues = [
  "receipt",
  "payment_proof",
  "voucher",
  "signed_voucher",
  "payee_signature",
] as const;

export type ReimbursementAttachmentPurpose =
  (typeof reimbursementAttachmentPurposeValues)[number];

export const reimbursementAttachmentPurposeEnum = pgEnum(
  "reimbursement_attachment_purpose",
  reimbursementAttachmentPurposeValues
);

// Tables
export const reimbursement = pgTable(
  "reimbursement",
  {
    approvalScreenshotKey: text("approval_screenshot_key"),
    bankAccountIfscCode: text("bank_account_ifsc_code"),
    bankAccountName: text("bank_account_name"),
    /** Plain text from before encryption; see `bankAccount.accountNumber`. */
    bankAccountNumber: text("bank_account_number"),
    /** Encrypted copy of the payee's account number (`requestPayoutContext`). */
    bankAccountNumberEncrypted: text("bank_account_number_encrypted"),
    bankAccountNumberLast4: text("bank_account_number_last4"),
    /** Plain text from before encryption; see `bankAccount.accountNumber`. */
    bankAccountUpiId: text("bank_account_upi_id"),
    /**
     * The payee's UPI ID or number, copied with the bank details and
     * encrypted; finance pays by either.
     */
    bankAccountUpiIdEncrypted: text("bank_account_upi_id_encrypted"),
    bankAccountUpiIdMasked: text("bank_account_upi_id_masked"),
    /** Programme the expense is charged to when it has no event. */
    chargedProgrammeId: uuid("charged_programme_id").references(
      () => programme.id,
      { onDelete: "restrict" }
    ),
    /** Optional project under the charged programme. */
    chargedProjectId: uuid("charged_project_id"),
    /** Which work the expense served; see `expenseProgrammeOf`. */
    chargedTo: expenseChargedToEnum("charged_to").notNull(),
    /**
     * Cost centre ("City") of a request with no event; null when it has an
     * event, whose cost centre it uses (`requestCostCentreId`). Null on
     * older requests that never recorded a city.
     */
    costCentreId: uuid("cost_centre_id").references(() => costCentre.id, {
      onDelete: "restrict",
    }),
    createdAt: timestamp("created_at").notNull(),
    /**
     * Who raised the request. Usually the claimant (`userId`); finance raises
     * one for someone else with `requests.create_for_others`. Null on rows
     * from before this column.
     */
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    eventId: uuid("event_id").references(() => teamEvent.id, {
      onDelete: "set null",
    }),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    id: uuid("id").primaryKey(),
    /**
     * When the programme lead approved, before finance (see "Approval
     * policy"). Cleared when an edit changes what they approved.
     */
    leadApprovedAt: timestamp("lead_approved_at"),
    leadApprovedBy: text("lead_approved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Finance approved while the lead's approval was outstanding, and why. */
    leadSkipReason: text("lead_skip_reason"),
    rejectionReason: text("rejection_reason"),
    reviewedAt: timestamp("reviewed_at"),
    reviewedBy: text("reviewed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    status: reimbursementStatusEnum("status").default("pending").notNull(),
    submittedAt: timestamp("submitted_at"),
    title: text("title").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    /** The claimant: owns the request and is reimbursed. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /**
     * Voided after it reached the books (finance Option B): the request stays,
     * with its attachments and history, and the posting run reverses its
     * entries on the void day. `voided_at` and `void_reason` go together.
     */
    voidedAt: timestamp("voided_at"),
    voidedBy: text("voided_by").references(() => user.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),
  },
  (table) => [
    index("reimbursement_userId_idx").on(table.userId),
    index("reimbursement_createdBy_idx").on(table.createdBy),
    index("reimbursement_status_idx").on(table.status),
    index("reimbursement_eventId_idx").on(table.eventId),
    index("reimbursement_chargedProgrammeId_idx").on(table.chargedProgrammeId),
    index("reimbursement_costCentreId_idx").on(table.costCentreId),
    // A project must sit under the charged programme.
    foreignKey({
      columns: [table.chargedProjectId, table.chargedProgrammeId],
      foreignColumns: [project.id, project.programmeId],
      name: "reimbursement_charged_project_programme_fk",
    }).onDelete("restrict"),
    check(
      "reimbursement_charged_to_chk",
      sql`(${table.chargedTo} = 'event' AND ${table.eventId} IS NOT NULL AND ${table.chargedProgrammeId} IS NULL AND ${table.chargedProjectId} IS NULL) OR (${table.chargedTo} = 'programme' AND ${table.eventId} IS NULL AND ${table.chargedProgrammeId} IS NOT NULL) OR (${table.chargedTo} = 'organisation' AND ${table.eventId} IS NULL AND ${table.chargedProgrammeId} IS NULL AND ${table.chargedProjectId} IS NULL)`
    ),
    // A request linked to an event reads the event's cost centre and
    // stores none of its own, so the two can never drift.
    check(
      "reimbursement_cost_centre_chk",
      sql`${table.eventId} IS NULL OR ${table.costCentreId} IS NULL`
    ),
    check(
      "reimbursement_rejection_reason_chk",
      sql`((status = 'rejected'::reimbursement_status) AND (rejection_reason IS NOT NULL)) OR ((status <> 'rejected'::reimbursement_status) AND (rejection_reason IS NULL))`
    ),
    check(
      "reimbursement_lead_approval_chk",
      sql`${table.leadApprovedAt} IS NULL OR ${table.leadSkipReason} IS NULL`
    ),
    check(
      "reimbursement_void_chk",
      sql`(voided_at IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND void_reason IS NOT NULL)`
    ),
  ]
);

export const reimbursementLineItem = pgTable(
  "reimbursement_line_item",
  {
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => expenseCategory.id),
    createdAt: timestamp("created_at").notNull(),
    description: text("description"),
    generateVoucher: boolean("generate_voucher").default(false).notNull(),
    id: uuid("id").primaryKey(),
    /** Who a cash voucher pays (for example a daily-wage labourer); printed as "Paid to". */
    payeeName: text("payee_name"),
    /** Optional E.164 Indian mobile of the person a cash voucher pays; printed on the voucher. */
    payeePhone: text("payee_phone"),
    /**
     * The payee's signature, drawn on the volunteer's phone before approval:
     * a PNG among the request's attachments, printed in the voucher's
     * Received by box. Unlinked (the file stays) when the item changes.
     */
    payeeSignatureAttachmentId: uuid(
      "payee_signature_attachment_id"
    ).references(() => reimbursementAttachment.id, { onDelete: "set null" }),
    /** When the payee signed. */
    payeeSignatureCapturedAt: timestamp("payee_signature_captured_at"),
    /** The volunteer (or finance) who collected the signature. */
    payeeSignatureCapturedBy: text("payee_signature_captured_by").references(
      () => user.id,
      { onDelete: "set null" }
    ),
    /** The statement shown above the pad, word for word. */
    payeeSignatureStatement: text("payee_signature_statement"),
    reimbursementId: uuid("reimbursement_id")
      .notNull()
      .references(() => reimbursement.id, { onDelete: "cascade" }),
    /** The voucher signed or thumb-printed by the payee, uploaded after approval. */
    signedVoucherAttachmentId: uuid("signed_voucher_attachment_id").references(
      () => reimbursementAttachment.id,
      { onDelete: "set null" }
    ),
    sortOrder: integer("sort_order").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    voucherAttachmentId: uuid("voucher_attachment_id").references(
      () => reimbursementAttachment.id,
      { onDelete: "set null" }
    ),
  },
  (table) => [
    index("reimbursement_line_item_reimbursementId_idx").on(
      table.reimbursementId
    ),
  ]
);

export const reimbursementAttachment = pgTable(
  "reimbursement_attachment",
  {
    createdAt: timestamp("created_at").notNull(),
    filename: text("filename"),
    id: uuid("id").primaryKey(),
    mimeType: text("mime_type"),
    objectKey: text("object_key"),
    /** Set by whoever adds the file; never defaulted, so nothing is a receipt by accident. */
    purpose: reimbursementAttachmentPurposeEnum("purpose").notNull(),
    reimbursementId: uuid("reimbursement_id")
      .notNull()
      .references(() => reimbursement.id, { onDelete: "cascade" }),
    type: attachmentTypeEnum("type").notNull(),
    url: text("url"),
  },
  (table) => [
    index("reimbursement_attachment_reimbursementId_idx").on(
      table.reimbursementId
    ),
  ]
);

export const reimbursementHistory = pgTable(
  "reimbursement_history",
  {
    action: historyActionEnum("action").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull(),
    id: uuid("id").primaryKey(),
    metadata: jsonb("metadata"),
    note: text("note"),
    reimbursementId: uuid("reimbursement_id")
      .notNull()
      .references(() => reimbursement.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("reimbursement_history_reimbursementId_idx").on(
      table.reimbursementId
    ),
  ]
);

// Relations
export const reimbursementRelations = relations(
  reimbursement,
  ({ one, many }) => ({
    attachments: many(reimbursementAttachment),
    chargedProgramme: one(programme, {
      fields: [reimbursement.chargedProgrammeId],
      references: [programme.id],
    }),
    creator: one(user, {
      fields: [reimbursement.createdBy],
      references: [user.id],
      relationName: "reimbursement_creator",
    }),
    event: one(teamEvent, {
      fields: [reimbursement.eventId],
      references: [teamEvent.id],
    }),
    history: many(reimbursementHistory),
    leadApprover: one(user, {
      fields: [reimbursement.leadApprovedBy],
      references: [user.id],
      relationName: "reimbursement_lead_approver",
    }),
    lineItems: many(reimbursementLineItem),
    reviewer: one(user, {
      fields: [reimbursement.reviewedBy],
      references: [user.id],
      relationName: "reimbursement_reviewer",
    }),
    user: one(user, {
      fields: [reimbursement.userId],
      references: [user.id],
    }),
  })
);

export const reimbursementLineItemRelations = relations(
  reimbursementLineItem,
  ({ one }) => ({
    category: one(expenseCategory, {
      fields: [reimbursementLineItem.categoryId],
      references: [expenseCategory.id],
    }),
    reimbursement: one(reimbursement, {
      fields: [reimbursementLineItem.reimbursementId],
      references: [reimbursement.id],
    }),
    voucherAttachment: one(reimbursementAttachment, {
      fields: [reimbursementLineItem.voucherAttachmentId],
      references: [reimbursementAttachment.id],
    }),
  })
);

export const reimbursementAttachmentRelations = relations(
  reimbursementAttachment,
  ({ one }) => ({
    reimbursement: one(reimbursement, {
      fields: [reimbursementAttachment.reimbursementId],
      references: [reimbursement.id],
    }),
  })
);

export const reimbursementHistoryRelations = relations(
  reimbursementHistory,
  ({ one }) => ({
    actor: one(user, {
      fields: [reimbursementHistory.actorId],
      references: [user.id],
    }),
    reimbursement: one(reimbursement, {
      fields: [reimbursementHistory.reimbursementId],
      references: [reimbursement.id],
    }),
  })
);
