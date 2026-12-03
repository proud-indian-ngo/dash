import { loadConsentState, recordConsents } from "@pi-dash/db/queries/consent";
import { enqueue } from "@pi-dash/jobs/enqueue";
import { withFireAndForgetLog } from "@pi-dash/observability";
import { optionalConsentPurposes } from "@pi-dash/shared/consent";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import { runSessionAuditedAction } from "@/lib/audit";
import { HttpError } from "@/lib/http-error";
import { authMiddleware } from "@/middleware/auth";

/** The signed-in person's latest answer for each purpose. */
export const getMyConsents = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await loadConsentState(context.session.user.id);
  });

/** The consent page: agree to the notice in force and answer WhatsApp groups. */
export const agreeToNoticeFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      account: z.literal(true),
      age_18_plus: z.literal(true),
      whatsapp_groups: z.boolean(),
    })
  )
  .handler(async ({ context, data }) => {
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "consent.agree",
        metadata: { changedFields: Object.keys(data) },
      },
      () =>
        recordConsents({
          answers: data,
          channel: "consent_prompt",
          userId: session.user.id,
        })
    );
    // A no takes them out of their groups. A yes adds them to their default
    // group (accounts made by an admin or an assistant aren't in it yet)
    // without re-inviting them to team or event groups they left, and
    // without taking anyone out of the orientation group.
    if (data.whatsapp_groups) {
      const userId = session.user.id;
      const isOriented = session.user.role !== "unoriented_volunteer";
      withFireAndForgetLog(
        { action: "joinDefaultWhatsAppGroup", userId },
        async () => {
          await enqueue("whatsapp-manage-orientation", {
            isOriented,
            joinOnly: true,
            userId,
          });
        }
      );
    } else {
      syncWhatsAppGroups(session.user.id);
    }
  });

/** Settings: give or withdraw one optional consent. */
export const setConsentFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      granted: z.boolean(),
      purpose: z.enum(optionalConsentPurposes),
    })
  )
  .handler(async ({ context, data }) => {
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: data.granted ? "consent.give" : "consent.withdraw",
        metadata: { changedFields: [data.purpose] },
      },
      () =>
        recordConsents({
          answers: { [data.purpose]: data.granted },
          channel: "settings",
          userId: session.user.id,
        })
    );
    if (data.purpose === "whatsapp_groups") {
      syncWhatsAppGroups(session.user.id);
    }
  });

function syncWhatsAppGroups(userId: string) {
  withFireAndForgetLog({ action: "syncWhatsAppGroups", userId }, async () => {
    await enqueue("whatsapp-sync-user", { userId });
  });
}
