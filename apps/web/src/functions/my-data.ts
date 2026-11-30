import { auth } from "@pi-dash/auth";
import { hasPassword } from "@pi-dash/auth/assistant-sign-up";
import { ADMIN_TIER_ROLES, TECHNICAL_ROLE_IDS } from "@pi-dash/db/permissions";
import { logSelfServiceRequest } from "@pi-dash/db/queries/data-rights";
import { ownErasureBlocker } from "@pi-dash/db/queries/erase-account";
import { loadNominee, saveNominee } from "@pi-dash/db/queries/nominee";
import { loadPersonalData } from "@pi-dash/db/queries/personal-data";
import { eraseAccountAndFollowUp } from "@pi-dash/jobs/erase-account";
import { DATA_PROTECTION_CONTACT } from "@pi-dash/shared/consent";
import { DATA_RECIPIENTS, nomineeSchema } from "@pi-dash/shared/data-rights";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import { runSessionAuditedAction } from "@/lib/audit";
import { HttpError } from "@/lib/http-error";
import { authMiddleware } from "@/middleware/auth";

/**
 * The signed-in person's data, for their access request (DPDP s.11): what we
 * hold, who else handles it, and whom to ask. A POST, so it is audited.
 */
export const exportMyDataFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      session,
      context.headers,
      { action: "data_rights.export" },
      async () => {
        const data = await loadPersonalData(session.user.id);
        if (!data) {
          throw new HttpError(404, "Account not found");
        }
        await logSelfServiceRequest({ kind: "access", user: session.user });
        return {
          about: {
            contact: DATA_PROTECTION_CONTACT,
            controller: "Proud Indian, a charitable trust in Bengaluru",
            sharedWith: DATA_RECIPIENTS,
          },
          exportedAt: new Date().toISOString(),
          ...data,
        };
      }
    );
  });

/**
 * Erases the signed-in person's account (DPDP s.12(3)) after they confirm
 * with their password. See `eraseOwnAccount` for what goes and what stays.
 */
export const deleteMyAccountFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ password: z.string().min(1).max(128) }))
  .handler(async ({ context, data }) => {
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    const userId = session.user.id;
    await runSessionAuditedAction(
      session,
      context.headers,
      { action: "data_rights.erase", target: { id: userId, type: "user" } },
      async () => {
        const role = session.user.role ?? "unoriented_volunteer";
        if (ADMIN_TIER_ROLES.has(role) || TECHNICAL_ROLE_IDS.has(role)) {
          throw new HttpError(
            409,
            "Admin accounts can't be deleted here. Ask another admin to change your role first."
          );
        }
        if (!(await hasPassword(userId))) {
          throw new HttpError(
            409,
            "Set a password in Settings > Account first, so we can check it's you."
          );
        }
        try {
          await auth.api.verifyPassword({
            body: { password: data.password },
            headers: context.headers,
          });
        } catch {
          throw new HttpError(400, "That password isn't right.");
        }
        const blocker = await ownErasureBlocker(userId);
        if (blocker) {
          throw new HttpError(409, blocker);
        }

        if (!(await eraseAccountAndFollowUp(userId, "request"))) {
          throw new HttpError(404, "Account not found");
        }
      }
    );
  });

/** The signed-in person's nominee, or null. */
export const getMyNomineeFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await loadNominee(context.session.user.id);
  });

/** Names, replaces or (with null) removes the signed-in person's nominee. */
export const saveMyNomineeFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ nominee: nomineeSchema.nullable() }))
  .handler(async ({ context, data }) => {
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: data.nominee
          ? "data_rights.nominate"
          : "data_rights.remove_nominee",
        metadata: { changedFields: ["nominee"] },
      },
      async () => {
        await saveNominee(session.user.id, data.nominee);
        await logSelfServiceRequest({
          details: data.nominee ? "Named a nominee" : "Removed their nominee",
          kind: "nomination",
          user: session.user,
        });
      }
    );
  });
