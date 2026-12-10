import { getCurrentTraceId } from "@pi-dash/observability/trace-store";
import { sql } from "drizzle-orm";
import {
  type Db,
  type DrizzleTransactionLike,
  fromDrizzle,
  type PgBoss,
  type SendOptions,
} from "pg-boss";

import { ensureBossReady, getBoss } from "./boss-instance";
import type { JobName, JobPayloads } from "./types";

export type * from "./types";

export const QUEUE_NAMES: JobName[] = [
  "apply-retention",
  "backup-r2",
  "review-inactive-accounts",
  "cleanup-notifications",
  "cleanup-r2-orphans",
  "cleanup-stale-scheduled-recipients",
  "close-due-resolutions",
  "collect-esign-signatures",
  "close-expired-rsvp-polls",
  "close-rsvp-poll-on-cancel",
  "delete-r2-object",
  "deliver-contribution-receipt",
  "ensure-fiscal-years",
  "expire-event-interests",
  "expire-import-rows",
  "flush-held-notifications",
  "generate-compliance-items",
  "generate-cash-voucher",
  "immich-delete-album",
  "immich-delete-asset",
  "immich-sync-photo",
  "issue-contribution-receipt",
  "ledger-post-pending",
  "ledger-post-source",
  "notify-added-to-event",
  "notify-added-to-team",
  "notify-advance-payment-approved",
  "notify-advance-payment-rejected",
  "notify-advance-payment-submitted",
  "notify-circular-issued",
  "notify-event-cancelled",
  "notify-event-created",
  "notify-event-feedback-open",
  "notify-event-interest-approved",
  "notify-event-interest-received",
  "notify-event-interest-rejected",
  "notify-event-volunteer-left",
  "notify-event-update-approved",
  "notify-event-update-pending",
  "notify-event-update-posted",
  "notify-event-update-rejected",
  "notify-event-updated",
  "notify-event-project-cleared",
  "notify-kalakriti-guardian-access",
  "notify-kalakriti-guardian-reactivated",
  "notify-kalakriti-registration-closed",
  "notify-kalakriti-registration-open",
  "notify-kalakriti-schedule-changed",
  "notify-kalakriti-transport-changed",
  "notify-meeting-notice",
  "notify-password-reset",
  "notify-photo-approved",
  "notify-photo-rejected",
  "notify-reimbursement-approved",
  "notify-reimbursement-claimant-changed",
  "notify-reimbursement-raised-for-you",
  "notify-reimbursement-rejected",
  "notify-reimbursement-submitted",
  "notify-removed-from-event",
  "notify-removed-from-team",
  "notify-resolution-decided",
  "notify-role-changed",
  "notify-team-deleted",
  "notify-team-role-changed",
  "notify-team-updated",
  "notify-user-banned",
  "notify-user-deactivated",
  "notify-user-reactivated",
  "notify-user-unbanned",
  "notify-user-welcome",
  "notify-users-added-to-event",
  "notify-utilisation-certificate",
  "notify-vendor-approved",
  "notify-vendor-auto-approved",
  "notify-vendor-payment-approved",
  "notify-vendor-payment-rejected",
  "notify-vendor-payment-submitted",
  "notify-vendor-unapproved",
  "notify-vp-fully-paid",
  "notify-vp-invoice-approved",
  "notify-vp-invoice-rejected",
  "notify-vp-invoice-submitted",
  "notify-vpt-approved",
  "gift-a-smile-delivery-note",
  "gift-a-smile-donor-message",
  "gift-a-smile-expire-holds",
  "gift-a-smile-fundraiser-email",
  "gift-a-smile-reconcile",
  "gift-a-smile-refund",
  "gift-a-smile-refund-note",
  "notify-vpt-cascade-rejected",
  "notify-vpt-rejected",
  "notify-vpt-submitted",
  "posthog-delete-person",
  "process-event-reminders",
  "process-post-event-reminders",
  "razorpay-reconcile",
  "razorpay-sync-payment",
  "razorpay-sync-refund",
  "razorpay-sync-settlement",
  "send-event-rsvp-polls",
  "send-first-event-reminders",
  "remind-feedback-deadline",
  "remind-kalakriti-registration-close",
  "remind-photo-approval",
  "remind-stale-requests",
  "remind-compliance-items",
  "remind-trustee-terms",
  "retimestamp-governance-archives",
  "scan-whatsapp-groups",
  "send-bulk-notification",
  "send-contribution-receipt",
  "send-contribution-receipt-whatsapp",
  "send-donation-certificate",
  "send-single-rsvp-poll",
  "send-notification",
  "send-scheduled-message",
  "send-scheduled-whatsapp",
  "send-weekly-events-digest",
  "send-whatsapp",
  "store-contribution-receipt-pdf",
  "sweep-signing-jobs",
  "sync-gift-a-smile-deploy",
  "sync-public-events-deploy",
  "sync-whatsapp-status",
  "whatsapp-add-member",
  "whatsapp-add-member-team",
  "whatsapp-add-members",
  "whatsapp-create-group",
  "whatsapp-manage-orientation",
  "whatsapp-remove-from-all-groups",
  "whatsapp-remove-member",
  "whatsapp-remove-member-team",
  "whatsapp-sync-user",
];

// -- Constants (read from process.env to avoid importing @pi-dash/env/server) --

export const PHOTO_NOTIFICATION_DELAY_SECONDS =
  Number(process.env.PHOTO_NOTIFICATION_DELAY_SECONDS) || 120;

// -- Enqueue -------------------------------------------------------------------

export interface EnqueueOptions extends SendOptions {
  /** Explicit trace ID. Falls back to AsyncLocalStorage via getCurrentTraceId(). */
  traceId?: string;
}

/**
 * Runs pg-boss's SQL in a Drizzle transaction: a job sent with
 * `{ db: inTransaction(tx) }` is queued only if the transaction commits.
 */
export function inTransaction(tx: DrizzleTransactionLike): Db {
  return fromDrizzle(tx, sql);
}

/**
 * Enqueue a pg-boss job. Injects `__traceId` into the payload for end-to-end
 * trace correlation. Handlers extract and strip this field before passing
 * clean data to business logic (see create-handler.ts extractTraceId).
 */
export async function enqueue<T extends JobName>(
  name: T,
  data: JobPayloads[T],
  options?: EnqueueOptions
): Promise<string | null> {
  let boss: PgBoss;
  try {
    boss = getBoss();
  } catch {
    boss = await ensureBossReady();
  }
  const { traceId: explicitTraceId, ...sendOptions } = options ?? {};
  const resolvedTraceId = explicitTraceId ?? getCurrentTraceId();
  const payload = resolvedTraceId
    ? { ...(data as object), __traceId: resolvedTraceId }
    : (data as object);
  return await boss.send(name, payload, sendOptions);
}
