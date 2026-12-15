import { createRequestLogger } from "evlog";
import type { PgBoss } from "pg-boss";

// Read from process.env to avoid importing @pi-dash/env/server (see enqueue.ts).
const hasWebsiteDispatchToken = (): boolean =>
  !!process.env.WEBSITE_DISPATCH_TOKEN;

const hasSigningService = (): boolean =>
  !!(process.env.SIGNING_SERVICE_URL && process.env.SIGNING_SERVICE_TOKEN);

const hasLeegality = (): boolean =>
  !!(process.env.LEEGALITY_API_URL && process.env.LEEGALITY_AUTH_TOKEN);

const hasR2Backup = (): boolean =>
  !!(
    process.env.R2_BACKUP_BUCKET_NAME &&
    process.env.R2_BACKUP_ACCESS_KEY &&
    process.env.R2_BACKUP_SECRET_ACCESS_KEY
  );

const IST_TIMEZONE = "Asia/Kolkata";

/**
 * Razorpay reconcile runs whenever ingestion is on (key id and webhook
 * secret), never with a test key on a production server. Without the key
 * secret it only syncs payments stuck in the queue and recounts their
 * batches; with it, it also lists payments and refunds from the API. The
 * job checks again before it runs.
 */
const razorpayReconcileOn = (): boolean => {
  const keyId = process.env.RAZORPAY_KEY_ID ?? "";
  const configured = Boolean(keyId && process.env.RAZORPAY_WEBHOOK_SECRET);
  const testInProduction =
    keyId.startsWith("rzp_test_") && process.env.NODE_ENV === "production";
  return configured && !testInProduction;
};

export async function registerSchedules(boss: PgBoss): Promise<void> {
  // Daily at 8:00 AM IST — remind approvers about stale pending requests
  await boss.schedule(
    "remind-stale-requests",
    "0 8 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Daily at 9:00 AM IST — remind members about feedback deadlines
  await boss.schedule(
    "remind-feedback-deadline",
    "0 9 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Weekly on Monday at 6:00 AM IST — scan WhatsApp group membership
  await boss.schedule(
    "scan-whatsapp-groups",
    "0 6 * * 1",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Daily at 2:30 AM IST — apply the retention schedule to logs
  await boss.schedule(
    "apply-retention",
    "30 2 * * *",
    {},
    { expireInSeconds: 600, missed: "once", retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Weekly on Tuesday at 10:00 AM IST — warn, then erase, inactive volunteers
  await boss.schedule(
    "review-inactive-accounts",
    "0 10 * * 2",
    {},
    { expireInSeconds: 1800, missed: "once", retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Daily at 2:00 AM IST — clean up old notifications
  await boss.schedule(
    "cleanup-notifications",
    "0 2 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Every minute — send email and WhatsApp held for the batching window,
  // as the original message or as a digest
  await boss.schedule(
    "flush-held-notifications",
    "* * * * *",
    {},
    { expireInSeconds: 600, retryLimit: 0, tz: IST_TIMEZONE }
  );

  // Monthly on 1st at 4:00 AM IST — clean up orphaned R2 objects
  await boss.schedule(
    "cleanup-r2-orphans",
    "0 4 1 * *",
    { dryRun: false },
    { expireInSeconds: 3600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Monthly on 1st at 5:00 AM IST — make sure the current and next fiscal
  // year exist with their periods (the January run creates next April's year)
  await boss.schedule(
    "ensure-fiscal-years",
    "0 5 1 * *",
    {},
    {
      expireInSeconds: 600,
      retryLimit: 2,
      tz: IST_TIMEZONE,
      missed: "once",
    }
  );

  // Daily at 12:30 AM IST — close circulars whose response date has passed
  await boss.schedule(
    "close-due-resolutions",
    "30 0 * * *",
    {},
    {
      expireInSeconds: 600,
      retryLimit: 2,
      tz: IST_TIMEZONE,
      missed: "once",
    }
  );

  // Monthly on the 10th at 3:15 AM IST — renew long-term copies of signed
  // governance documents whose yearly document timestamp is due
  await boss.schedule(
    "retimestamp-governance-archives",
    "15 3 10 * *",
    {},
    {
      expireInSeconds: 1800,
      retryLimit: 2,
      tz: IST_TIMEZONE,
      missed: "once",
    }
  );

  // Daily at 2:45 AM IST — create the compliance calendar's coming items
  await boss.schedule(
    "generate-compliance-items",
    "45 2 * * *",
    {},
    {
      expireInSeconds: 600,
      retryLimit: 2,
      tz: IST_TIMEZONE,
      missed: "once",
    }
  );

  // Daily at 9:15 AM IST — compliance items due in 30, 7 or 1 days
  await boss.schedule(
    "remind-compliance-items",
    "15 9 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Daily at 9:00 AM IST — trustee terms ending in 90, 30 or 7 days
  await boss.schedule(
    "remind-trustee-terms",
    "0 9 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Daily at 2:30 AM IST — apply the retention policy to uploaded import rows
  await boss.schedule(
    "expire-import-rows",
    "30 2 * * *",
    {},
    {
      expireInSeconds: 600,
      retryLimit: 2,
      tz: IST_TIMEZONE,
      missed: "once",
    }
  );

  // Daily at 3:30 AM IST — post every income record not up to date in the
  // books (a backstop for the per-record jobs, and the backfill from the
  // cutover); records unchanged since their last look are skipped, except
  // on Sundays, when every record is looked at
  await boss.schedule(
    "ledger-post-pending",
    "30 3 * * *",
    { reason: "scheduled" },
    {
      expireInSeconds: 60 * 60,
      retryLimit: 0,
      tz: IST_TIMEZONE,
      missed: "once",
    }
  );

  // Monthly on 1st at 3:00 AM IST — clean up stale scheduled message recipients
  await boss.schedule(
    "cleanup-stale-scheduled-recipients",
    "0 3 1 * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Daily at 10:00 AM IST — remind team leads about pending photo approvals
  await boss.schedule(
    "remind-photo-approval",
    "0 10 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Every 15 minutes — process pre-event reminders (configurable per event)
  await boss.schedule(
    "process-event-reminders",
    "*/15 * * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Every 15 minutes — day-before reminder to new volunteers for their first event
  await boss.schedule(
    "send-first-event-reminders",
    "*/15 * * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Hourly — post-event reminders (feedback nudge, attendance, photo upload)
  await boss.schedule(
    "process-post-event-reminders",
    "0 * * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Every 15 minutes — post RSVP polls 3 days before eligible events
  await boss.schedule(
    "send-event-rsvp-polls",
    "*/15 * * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Hourly — close RSVP polls for events that have started
  await boss.schedule(
    "close-expired-rsvp-polls",
    "0 * * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Daily at midnight IST — expire interest requests still pending when their
  // event started (no notifications)
  await boss.schedule(
    "expire-event-interests",
    "0 0 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Monday at 7:00 AM IST — weekly upcoming events digest
  await boss.schedule(
    "send-weekly-events-digest",
    "0 7 * * 1",
    {},
    { expireInSeconds: 600, retryLimit: 2, tz: IST_TIMEZONE }
  );

  // Every 6 hours — sync Razorpay payments stuck in the queue and, with the
  // key secret, catch payments and refunds whose webhooks were missed, over
  // the last three days
  if (razorpayReconcileOn()) {
    await boss.schedule(
      "razorpay-reconcile",
      "15 */6 * * *",
      { reason: "scheduled" },
      { expireInSeconds: 4 * 60 * 60, retryLimit: 0, tz: IST_TIMEZONE }
    );
  } else {
    await boss.unschedule("razorpay-reconcile");
  }

  // Every 10 minutes — expire DSC helper jobs past their 15 minutes and delete
  // the R2 blobs of ended ones, which creating a job alone leaves while no
  // one signs. The worker is registered by the web server, which holds the
  // KeySeal server.
  if (hasSigningService()) {
    await boss.schedule(
      "sweep-signing-jobs",
      "*/10 * * * *",
      {},
      { expireInSeconds: 540, retryLimit: 0, tz: IST_TIMEZONE }
    );
  } else {
    await boss.unschedule("sweep-signing-jobs");
  }

  // Every 10 minutes — record the Aadhaar eSign signatures made on Leegality
  // since the last check, for trustees who didn't come back to press "I've signed"
  if (hasLeegality()) {
    await boss.schedule(
      "collect-esign-signatures",
      "*/10 * * * *",
      {},
      { expireInSeconds: 540, retryLimit: 0, tz: IST_TIMEZONE }
    );
  } else {
    await boss.unschedule("collect-esign-signatures");
  }

  // Daily at 1:30 AM IST — copy new and changed R2 objects to the backup
  // bucket, and delete backup copies 30 days after their object went
  if (hasR2Backup()) {
    await boss.schedule(
      "backup-r2",
      "30 1 * * *",
      {},
      {
        expireInSeconds: 4 * 60 * 60,
        missed: "once",
        retryLimit: 0,
        tz: IST_TIMEZONE,
      }
    );
  } else {
    await boss.unschedule("backup-r2");
    const log = createRequestLogger({ method: "SYSTEM", path: "jobs/startup" });
    log.set({ event: "r2_backup_not_configured" });
    log.warn("R2 backup bucket not configured; the nightly R2 backup is off");
    log.emit();
  }

  // Every minute — free Gift a Smile Wishes whose Hold lapsed without a
  // payment. The worker is registered by the web server, which holds the
  // Razorpay client.
  await boss.schedule(
    "gift-a-smile-expire-holds",
    "* * * * *",
    {},
    { expireInSeconds: 50, retryLimit: 0, tz: IST_TIMEZONE }
  );

  // 03:40 IST — compare Razorpay's payments with the Gift a Smile Baskets
  // and settle or list anything a webhook missed.
  await boss.schedule(
    "gift-a-smile-reconcile",
    "40 3 * * *",
    {},
    { expireInSeconds: 600, retryLimit: 1, tz: IST_TIMEZONE }
  );

  // Every 5 minutes — rebuild proudindian.ngo when the public events feed changes
  if (hasWebsiteDispatchToken()) {
    await boss.schedule(
      "sync-public-events-deploy",
      "*/5 * * * *",
      {},
      { expireInSeconds: 120, retryLimit: 0, tz: IST_TIMEZONE }
    );
    // Same, for the Gift a Smile wishlist feed
    await boss.schedule(
      "sync-gift-a-smile-deploy",
      "*/5 * * * *",
      {},
      { expireInSeconds: 120, retryLimit: 0, tz: IST_TIMEZONE }
    );
  } else {
    await boss.unschedule("sync-public-events-deploy");
    await boss.unschedule("sync-gift-a-smile-deploy");
  }
}
