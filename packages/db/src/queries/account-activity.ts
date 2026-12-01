import { INACTIVE_ACCOUNT_YEARS } from "@pi-dash/shared/retention";
import { sql } from "drizzle-orm";

import { db } from "..";
import { ADMIN_TIER_ROLES, TECHNICAL_ROLE_IDS } from "../permissions";
import { accountActivity } from "../schema/private/account-activity";

/** Called as each real (not impersonated) session starts. */
export async function recordSignIn(userId: string): Promise<void> {
  const now = new Date();
  await db
    .insert(accountActivity)
    .values({ lastSignInAt: now, userId })
    .onConflictDoUpdate({
      set: { lastSignInAt: now },
      target: accountActivity.userId,
    });
}

export interface InactiveAccount {
  email: string;
  id: string;
  lastActiveAt: Date;
  warnedAt: Date | null;
}

/**
 * Volunteers with no sign-in for INACTIVE_ACCOUNT_YEARS. Their last activity
 * is the latest of their recorded sign-in, their newest session (for
 * sign-ins before sign-ins were recorded) and when the account was made.
 * Admin tiers, technical roles, banned and already erased accounts are left
 * out.
 */
export async function findInactiveAccounts(): Promise<InactiveAccount[]> {
  const excludedRoles = [...ADMIN_TIER_ROLES, ...TECHNICAL_ROLE_IDS];
  const rows = await db.execute<{
    email: string;
    id: string;
    last_active_at: string;
    warned_at: string | null;
  }>(sql`
    select u.id, u.email, a.inactivity_warned_at as warned_at,
      greatest(
        a.last_sign_in_at,
        (select max(s.updated_at) from "session" s where s.user_id = u.id),
        u.created_at
      ) as last_active_at
    from "user" u
    left join private.account_activity a on a.user_id = u.id
    where coalesce(u.banned, false) = false
      and u.role not in ${excludedRoles}
      and greatest(
        a.last_sign_in_at,
        (select max(s.updated_at) from "session" s where s.user_id = u.id),
        u.created_at
      ) < now() - make_interval(years => ${INACTIVE_ACCOUNT_YEARS})
  `);
  return rows.map((row) => ({
    email: row.email,
    id: row.id,
    lastActiveAt: new Date(row.last_active_at),
    warnedAt: row.warned_at ? new Date(row.warned_at) : null,
  }));
}

export async function markInactivityWarned(userId: string): Promise<void> {
  const now = new Date();
  await db
    .insert(accountActivity)
    .values({ inactivityWarnedAt: now, lastSignInAt: new Date(0), userId })
    .onConflictDoUpdate({
      set: { inactivityWarnedAt: now },
      target: accountActivity.userId,
    });
}
