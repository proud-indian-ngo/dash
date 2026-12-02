import { roleRequiresTwoFactor } from "@pi-dash/db/queries/two-factor-roles";

/**
 * Stands in for a role that requires two-factor authentication until its
 * holder turns it on. No role grants it permissions, so every server check
 * that reads the session's role refuses until enrolment finishes.
 */
export const TWO_FACTOR_PENDING_ROLE = "two_factor_pending";

interface GateUser {
  role?: string | null;
  twoFactorEnabled?: boolean | null;
}

/**
 * The session the app authorizes with: someone whose role requires
 * two-factor (Settings > Roles) and who hasn't turned it on holds
 * `TWO_FACTOR_PENDING_ROLE` instead of their role. Better Auth's own
 * endpoints still see the stored role, which enrolment needs.
 */
export async function withTwoFactorGate<T extends { user: GateUser }>(
  session: T
): Promise<T> {
  if (
    session.user.twoFactorEnabled === true ||
    !(await roleRequiresTwoFactor(session.user.role ?? ""))
  ) {
    return session;
  }
  return {
    ...session,
    user: { ...session.user, role: TWO_FACTOR_PENDING_ROLE },
  };
}
