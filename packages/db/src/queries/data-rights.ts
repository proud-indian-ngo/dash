import type {
  DataRightsChannel,
  DataRightsKind,
  DataRightsStatus,
} from "@pi-dash/shared/data-rights";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { uuidv7 } from "uuidv7";

import { db } from "..";
import { user } from "../schema/auth";
import { dataRightsRequest } from "../schema/private/data-rights";

type Executor = Pick<typeof db, "insert">;

interface NewDataRightsRequest {
  channel: DataRightsChannel;
  createdBy: string | null;
  details?: string | null;
  kind: DataRightsKind;
  receivedAt: Date;
  requesterContact: string;
  requesterName: string;
}

/** Logs a request still to be answered, as one that came in by email. */
export async function logDataRightsRequest(
  request: NewDataRightsRequest
): Promise<string> {
  const id = uuidv7();
  await db.insert(dataRightsRequest).values({ ...request, id, status: "open" });
  return id;
}

/**
 * Logs a request the person answered for themselves in the dashboard, such
 * as downloading their data: done the moment it is made.
 */
export async function logSelfServiceRequest(
  request: {
    details?: string;
    kind: DataRightsKind;
    user: { email: string; id: string; name: string };
  },
  executor: Executor = db
): Promise<void> {
  const now = new Date();
  await executor.insert(dataRightsRequest).values({
    channel: "dashboard",
    closedAt: now,
    closedBy: request.user.id,
    createdBy: request.user.id,
    details: request.details ?? null,
    id: uuidv7(),
    kind: request.kind,
    outcome: "Done in the dashboard",
    receivedAt: now,
    requesterContact: request.user.email,
    requesterName: request.user.name,
    status: "done",
    userId: request.user.id,
  });
}

export interface DataRightsRequestRow {
  channel: DataRightsChannel;
  closedAt: Date | null;
  closedByName: string | null;
  details: string | null;
  id: string;
  kind: DataRightsKind;
  outcome: string | null;
  receivedAt: Date;
  requesterContact: string;
  requesterName: string;
  status: DataRightsStatus;
}

/** Every request, newest first. There are few enough to send them all. */
export async function listDataRightsRequests(): Promise<
  DataRightsRequestRow[]
> {
  const closer = alias(user, "closer");
  return await db
    .select({
      channel: dataRightsRequest.channel,
      closedAt: dataRightsRequest.closedAt,
      closedByName: closer.name,
      details: dataRightsRequest.details,
      id: dataRightsRequest.id,
      kind: dataRightsRequest.kind,
      outcome: dataRightsRequest.outcome,
      receivedAt: dataRightsRequest.receivedAt,
      requesterContact: dataRightsRequest.requesterContact,
      requesterName: dataRightsRequest.requesterName,
      status: dataRightsRequest.status,
    })
    .from(dataRightsRequest)
    .leftJoin(closer, eq(closer.id, dataRightsRequest.closedBy))
    .orderBy(desc(dataRightsRequest.receivedAt), desc(dataRightsRequest.id));
}

/** Records the answer to an open request. False when it was already closed. */
export async function closeDataRightsRequest(options: {
  closedBy: string;
  id: string;
  outcome: string;
  status: Exclude<DataRightsStatus, "open">;
}): Promise<boolean> {
  const closed = await db
    .update(dataRightsRequest)
    .set({
      closedAt: new Date(),
      closedBy: options.closedBy,
      outcome: options.outcome,
      status: options.status,
    })
    .where(
      and(
        eq(dataRightsRequest.id, options.id),
        eq(dataRightsRequest.status, "open")
      )
    )
    .returning({ id: dataRightsRequest.id });
  return closed.length > 0;
}
