import {
  DATA_REQUEST_RETENTION_YEARS,
  LOG_RETENTION_MONTHS,
  PSEUDONYMISED_ACTOR,
  RECORD_AUDIT_AREAS,
} from "@pi-dash/shared/retention";
import { and, isNotNull, lt, ne, notInArray, sql } from "drizzle-orm";

import { db } from "..";
import { auditLog } from "../schema/audit-log";
import { session } from "../schema/auth";
import { eventRsvpVote } from "../schema/event-rsvp";
import { dataRightsRequest } from "../schema/private/data-rights";

const logCutoff = sql`now() - make_interval(months => ${LOG_RETENTION_MONTHS})`;

/**
 * Applies the retention schedule to logs: sessions (IP and browser) and
 * WhatsApp RSVP votes go, old audit entries outside money and governance
 * lose their actor's name, and data requests go 3 years after closing.
 * Email and WhatsApp send logs prune themselves at 90 days.
 */
export async function applyRetention() {
  const [sessions, rsvpVotes, auditEntries, dataRequests] = await Promise.all([
    db
      .delete(session)
      .where(lt(session.createdAt, logCutoff))
      .returning({ id: session.id }),
    db
      .delete(eventRsvpVote)
      .where(lt(eventRsvpVote.votedAt, logCutoff))
      .returning({ id: eventRsvpVote.id }),
    // The one change the audit log takes: it stays complete, without names.
    db
      .update(auditLog)
      .set({ actorName: PSEUDONYMISED_ACTOR, impersonatorName: null })
      .where(
        and(
          lt(auditLog.attemptedAt, logCutoff),
          ne(auditLog.actorName, PSEUDONYMISED_ACTOR),
          notInArray(sql`split_part(${auditLog.action}, '.', 1)`, [
            ...RECORD_AUDIT_AREAS,
          ])
        )
      )
      .returning({ id: auditLog.id }),
    db
      .delete(dataRightsRequest)
      .where(
        and(
          isNotNull(dataRightsRequest.closedAt),
          lt(
            dataRightsRequest.closedAt,
            sql`now() - make_interval(years => ${DATA_REQUEST_RETENTION_YEARS})`
          )
        )
      )
      .returning({ id: dataRightsRequest.id }),
  ]);
  return {
    auditEntries: auditEntries.length,
    dataRequests: dataRequests.length,
    rsvpVotes: rsvpVotes.length,
    sessions: sessions.length,
  };
}
