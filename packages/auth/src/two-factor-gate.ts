import { ADMIN_TIER_ROLES } from "@pi-dash/db/permissions";

/**
 * Stands in for an admin-tier role until its holder turns on two-factor
 * authentication. No role grants it permissions, so every server check that
 * reads the session's role refuses until enrolment finishes.
 */
export const TWO_FACTOR_PENDING_ROLE = "two_factor_pending";

interface GateUser {
  role?: string | null;
  twoFactorEnabled?: boolean | null;
}

function needsTwoFactorEnrolment(user: GateUser): boolean {
  return (
    ADMIN_TIER_ROLES.has(user.role ?? "") && user.twoFactorEnabled !== true
  );
}

/**
 * The session the app authorizes with: an admin tier without two-factor
 * holds `TWO_FACTOR_PENDING_ROLE` instead of their role. Better Auth's own
 * endpoints still see the stored role, which enrolment needs.
 */
export function withTwoFactorGate<T extends { user: GateUser }>(session: T): T {
  if (!needsTwoFactorEnrolment(session.user)) {
    return session;
  }
  return {
    ...session,
    user: { ...session.user, role: TWO_FACTOR_PENDING_ROLE },
  };
}
