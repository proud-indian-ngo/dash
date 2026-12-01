import {
  CONSENT_NOTICE_VERSION,
  type ConsentChannel,
  type ConsentPurpose,
  type ConsentState,
  isCurrentAnswer,
} from "@pi-dash/shared/consent";
import { and, desc, eq, inArray } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

import { db } from "..";
import { consentRecord } from "../schema/private/consent";

type Executor = Pick<typeof db, "insert" | "select">;

/**
 * Each purpose's latest answer, left out when it was given to wording that
 * has since changed, so that question is asked again.
 */
export async function loadConsentState(
  userId: string,
  executor: Executor = db
): Promise<ConsentState> {
  const rows = await executor
    .select({
      granted: consentRecord.granted,
      noticeVersion: consentRecord.noticeVersion,
      purpose: consentRecord.purpose,
    })
    .from(consentRecord)
    .where(eq(consentRecord.userId, userId))
    .orderBy(desc(consentRecord.recordedAt), desc(consentRecord.id));
  const state: ConsentState = {};
  const seen = new Set<ConsentPurpose>();
  for (const row of rows) {
    if (seen.has(row.purpose)) {
      continue;
    }
    seen.add(row.purpose);
    if (isCurrentAnswer(row.purpose, row.noticeVersion)) {
      state[row.purpose] = {
        granted: row.granted,
        noticeVersion: row.noticeVersion,
      };
    }
  }
  return state;
}

/** Appends one row per answer, all against the notice in force. */
export async function recordConsents(
  options: {
    answers: Partial<Record<ConsentPurpose, boolean>>;
    channel: ConsentChannel;
    userId: string;
  },
  executor: Executor = db
): Promise<void> {
  const recordedAt = new Date();
  const rows = Object.entries(options.answers).map(([purpose, granted]) => ({
    channel: options.channel,
    granted: granted as boolean,
    id: uuidv7(),
    noticeVersion: CONSENT_NOTICE_VERSION,
    purpose: purpose as ConsentPurpose,
    recordedAt,
    userId: options.userId,
  }));
  if (rows.length > 0) {
    await executor.insert(consentRecord).values(rows);
  }
}

/**
 * Each person's latest answer on WhatsApp groups, and when they gave it.
 * Someone missing was never asked.
 */
export async function loadWhatsAppGroupsAnswers(
  userIds: string[]
): Promise<Map<string, { granted: boolean; recordedAt: Date }>> {
  if (userIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .selectDistinctOn([consentRecord.userId], {
      granted: consentRecord.granted,
      recordedAt: consentRecord.recordedAt,
      userId: consentRecord.userId,
    })
    .from(consentRecord)
    .where(
      and(
        eq(consentRecord.purpose, "whatsapp_groups"),
        inArray(consentRecord.userId, userIds)
      )
    )
    .orderBy(
      consentRecord.userId,
      desc(consentRecord.recordedAt),
      desc(consentRecord.id)
    );
  return new Map(
    rows.map((row) => [
      row.userId,
      { granted: row.granted, recordedAt: row.recordedAt },
    ])
  );
}
