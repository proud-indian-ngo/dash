import { logSelfServiceRequest } from "@pi-dash/db/queries/data-rights";
import { loadPersonalData } from "@pi-dash/db/queries/personal-data";
import { DATA_PROTECTION_CONTACT } from "@pi-dash/shared/consent";
import { DATA_RECIPIENTS } from "@pi-dash/shared/data-rights";
import { createServerFn } from "@tanstack/react-start";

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
