import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { auditLog } from "@pi-dash/db/schema/audit-log";
import { user } from "@pi-dash/db/schema/auth";
import { ensureCurrentConsent } from "@pi-dash/db/seed-consent";
import { and, desc, eq } from "drizzle-orm";

import { enableTwoFactor } from "./two-factor-seed";

/**
 * People for the two-factor spec, one per test so they run in parallel.
 * Setup recreates them each run.
 *
 * - `pending`: a super_admin without two-factor, as every admin was the day
 *   it shipped.
 * - `totp` and `backup`: volunteers with two-factor on; `backup` has codes.
 * - `optional`: a volunteer who turns it on in Settings.
 * - `reset`: an admin with two-factor whose phone is lost.
 * - `oauth`: a volunteer with two-factor who connects an assistant.
 */
const PEOPLE = {
  backup: { role: "volunteer", twoFactor: true },
  oauth: { role: "volunteer", twoFactor: true },
  optional: { role: "volunteer", twoFactor: false },
  pending: { role: "super_admin", twoFactor: false },
  reset: { role: "admin", twoFactor: true },
  totp: { role: "volunteer", twoFactor: true },
} as const;
type Person = keyof typeof PEOPLE;

const PASSWORD = "E2E-two-factor-password-1";
const BACKUP_CODES = ["e2eB1-aaaaa", "e2eB2-bbbbb"];

const emailOf = (person: Person) => `e2e-2fa-${person}@pi-dash.test`;

async function setup(person: Person) {
  const email = emailOf(person);
  await db.delete(user).where(eq(user.email, email));
  const created = await auth.api.createUser({
    body: { email, name: `E2E Two-Factor ${person}`, password: PASSWORD },
  });
  const userId = created.user.id;
  await db
    .update(user)
    .set({ emailVerified: true, role: PEOPLE[person].role })
    .where(eq(user.id, userId));
  await ensureCurrentConsent(userId);
  if (PEOPLE[person].twoFactor) {
    await enableTwoFactor(userId, { backupCodes: BACKUP_CODES });
  }
  return { backupCodes: BACKUP_CODES, email, password: PASSWORD, userId };
}

/** The person's two-factor flag and the audit rows naming them. */
async function state(person: Person) {
  const [row] = await db
    .select({ id: user.id, twoFactorEnabled: user.twoFactorEnabled })
    .from(user)
    .where(eq(user.email, emailOf(person)));
  if (!row) {
    throw new Error(`No two-factor fixture for ${person}`);
  }
  const audits = await db
    .select({
      action: auditLog.action,
      actorRole: auditLog.actorRole,
      outcome: auditLog.outcome,
      targetId: auditLog.targetId,
    })
    .from(auditLog)
    .where(and(eq(auditLog.targetType, "user"), eq(auditLog.targetId, row.id)))
    .orderBy(desc(auditLog.attemptedAt));
  return { audits, twoFactorEnabled: row.twoFactorEnabled };
}

const [action, personArg] = process.argv.slice(2);
if (!(personArg && personArg in PEOPLE)) {
  throw new Error(`Unknown two-factor fixture person: ${personArg ?? ""}`);
}
const person = personArg as Person;
let result: unknown;
if (action === "setup") {
  result = await setup(person);
} else if (action === "state") {
  result = await state(person);
} else {
  throw new Error(`Unsupported two-factor fixture action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exit(0);
