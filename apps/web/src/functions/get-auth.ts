import { TWO_FACTOR_PENDING_ROLE } from "@pi-dash/auth/two-factor-gate";
import { loadConsentState } from "@pi-dash/db/queries/consent";
import { hasOutstandingPolicies } from "@pi-dash/db/queries/policies";
import { resolvePermissions } from "@pi-dash/db/queries/resolve-permissions";
import { roleRequiresTwoFactor } from "@pi-dash/db/queries/two-factor-roles";
import { type ConsentState, needsConsent } from "@pi-dash/shared/consent";
import { todayInKolkata } from "@pi-dash/shared/income";
import { createServerFn } from "@tanstack/react-start";
import { createRequestLogger } from "evlog";

import { authMiddleware } from "@/middleware/auth";

export const getAuth = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    if (!context.session) {
      return null;
    }

    const role = context.session.user.role ?? "unoriented_volunteer";
    const userId = context.session.user.id;

    try {
      // The policy register's "everyone" and the volunteer notice leave out
      // Kalakriti's external accounts.
      const isExternal = role === "external_user";
      const [permissions, policiesPending, consents, twoFactorRequired] =
        await Promise.all([
          resolvePermissions(role),
          isExternal ? false : hasOutstandingPolicies(userId, todayInKolkata()),
          isExternal ? ({} as ConsentState) : loadConsentState(userId),
          roleRequiresTwoFactor(role),
        ]);
      return {
        analyticsAsked: isExternal || consents.analytics !== undefined,
        analyticsConsent: consents.analytics?.granted === true,
        photosAsked: isExternal || consents.photos !== undefined,
        consentPending: !isExternal && needsConsent(consents),
        permissions,
        policiesPending,
        session: context.session,
        // authMiddleware swapped the role of an admin tier without 2FA.
        twoFactorPending: role === TWO_FACTOR_PENDING_ROLE,
        // The role requires it (Settings > Roles), so it can't be turned off.
        twoFactorRequired,
      };
    } catch (error) {
      const log = createRequestLogger();
      log.set({
        handler: "getAuth",
        role,
        userId,
      });
      log.error(error instanceof Error ? error : String(error), {
        step: "resolve-auth",
      });
      log.emit();
      // Rethrow: empty permissions would read as access denied, and the
      // client would cache that lockout for five minutes.
      throw error;
    }
  });
