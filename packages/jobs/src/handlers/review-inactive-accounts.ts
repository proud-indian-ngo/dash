import {
  findInactiveAccounts,
  markInactivityWarned,
} from "@pi-dash/db/queries/account-activity";
import { ownErasureBlocker } from "@pi-dash/db/queries/erase-account";
import { sendInactivityWarningEmail } from "@pi-dash/notifications/send/user";
import { INACTIVITY_WARNING_DAYS } from "@pi-dash/shared/retention";
import { createRequestLogger } from "evlog";
import type { Job } from "pg-boss";

import { eraseAccountAndFollowUp } from "../erase-account";

const DAY = 24 * 60 * 60 * 1000;

function formatDay(date: Date): string {
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    timeZone: "Asia/Kolkata",
    year: "numeric",
  });
}

/**
 * The trust's inactivity rule: a volunteer with no sign-in for three years
 * is warned by email, and erased INACTIVITY_WARNING_DAYS later unless they
 * sign in, which takes them off the list. Anyone with a claim or payment in
 * progress, or on the trustee register, is warned but never erased here.
 */
export async function handleReviewInactiveAccounts(
  _jobs: Job[]
): Promise<void> {
  const log = createRequestLogger({
    method: "JOB",
    path: "review-inactive-accounts",
  });
  const now = Date.now();
  let warned = 0;
  let unreachable = 0;
  const failedUserIds: string[] = [];
  let lastError: unknown;
  let erased = 0;
  let kept = 0;
  for (const account of await findInactiveAccounts()) {
    // A warning from an earlier spell of inactivity doesn't count.
    const { warnedAt } = account;
    if (!warnedAt || warnedAt <= account.lastActiveAt) {
      // The 30 days start only once the warning has gone out. Someone it
      // can't reach is never erased by this job.
      let sent: boolean;
      try {
        sent = await sendInactivityWarningEmail({
          deleteOn: formatDay(new Date(now + INACTIVITY_WARNING_DAYS * DAY)),
          toEmail: account.email,
        });
      } catch (error) {
        failedUserIds.push(account.id);
        lastError = error;
        continue;
      }
      if (!sent) {
        unreachable += 1;
        continue;
      }
      await markInactivityWarned(account.id);
      warned += 1;
      continue;
    }
    if (warnedAt.getTime() > now - INACTIVITY_WARNING_DAYS * DAY) {
      continue;
    }
    if (await ownErasureBlocker(account.id)) {
      kept += 1;
      continue;
    }
    if (await eraseAccountAndFollowUp(account.id, "inactive")) {
      erased += 1;
    }
  }
  log.set({
    erased,
    event: "inactive_accounts_reviewed",
    failedUserIds,
    kept,
    unreachable,
    warned,
  });
  if (lastError) {
    log.error(lastError instanceof Error ? lastError : String(lastError));
  }
  log.emit();
}
