import {
  closeDataRightsRequest,
  listDataRightsRequests,
  logDataRightsRequest,
} from "@pi-dash/db/queries/data-rights";
import {
  DATA_RIGHTS_TEXT_MAX,
  dataRightsChannelValues,
  dataRightsKindValues,
} from "@pi-dash/shared/data-rights";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import { assertServerPermission } from "@/lib/api-auth";
import { runSessionAuditedAction } from "@/lib/audit";
import { HttpError } from "@/lib/http-error";
import { authMiddleware } from "@/middleware/auth";

const PERMISSION = "privacy.requests";

export const listDataRightsRequestsFn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertServerPermission(context.session, PERMISSION);
    return await listDataRightsRequests();
  });

/** Logs a request that came in outside the dashboard, such as by email. */
export const logDataRightsRequestFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      channel: z.enum(dataRightsChannelValues),
      details: z.string().trim().max(DATA_RIGHTS_TEXT_MAX),
      kind: z.enum(dataRightsKindValues),
      receivedAt: z.coerce
        .date()
        .refine((date) => date.getTime() <= Date.now() + 86_400_000, {
          message: "The day it came in can't be in the future",
        }),
      requesterContact: z.string().trim().min(1).max(200),
      requesterName: z.string().trim().min(1).max(200),
    })
  )
  .handler(async ({ context, data }) => {
    const { session } = context;
    if (!session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "data_rights.log",
        metadata: { kind: data.kind },
      },
      async () => {
        await assertServerPermission(session, PERMISSION);
        const id = await logDataRightsRequest({
          ...data,
          createdBy: session.user.id,
          details: data.details || null,
        });
        return { id };
      }
    );
  });

/** Records how an open request was answered. */
export const closeDataRightsRequestFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      id: z.uuid(),
      outcome: z.string().trim().min(1).max(DATA_RIGHTS_TEXT_MAX),
      status: z.enum(["done", "refused"]),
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
        action: "data_rights.close",
        metadata: { status: data.status },
        target: { id: data.id, type: "data_rights_request" },
      },
      async () => {
        await assertServerPermission(session, PERMISSION);
        const closed = await closeDataRightsRequest({
          ...data,
          closedBy: session.user.id,
        });
        if (!closed) {
          throw new HttpError(409, "This request has already been answered.");
        }
      }
    );
  });
