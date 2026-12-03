import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { auditLog } from "@pi-dash/db/schema/audit-log";
import { session, user } from "@pi-dash/db/schema/auth";
import { role as roleTable } from "@pi-dash/db/schema/permission";
import { ensureCurrentConsent } from "@pi-dash/db/seed-consent";
import { createEmailVerificationToken } from "better-auth/api";
import { and, count, desc, eq, or } from "drizzle-orm";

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
 * - `unverified`: an admin with two-factor whose email is unverified again.
 * - `inactive`: a deactivated volunteer with two-factor.
 * - `custom`: holds a custom role whose requirement a super_admin turns on.
 */
type Person =
  | "backup"
  | "custom"
  | "inactive"
  | "oauth"
  | "optional"
  | "pending"
  | "reset"
  | "totp"
  | "unverified";

const PEOPLE: Record<
  Person,
  {
    emailVerified?: boolean;
    isActive?: boolean;
    role: string;
    twoFactor: boolean;
  }
> = {
  backup: { role: "volunteer", twoFactor: true },
  custom: { role: "e2e_2fa_custom", twoFactor: false },
  inactive: { isActive: false, role: "volunteer", twoFactor: true },
  oauth: { role: "volunteer", twoFactor: true },
  optional: { role: "volunteer", twoFactor: false },
  pending: { role: "super_admin", twoFactor: false },
  reset: { role: "admin", twoFactor: true },
  totp: { role: "volunteer", twoFactor: true },
  unverified: { emailVerified: false, role: "admin", twoFactor: true },
};

const PASSWORD = "E2E-two-factor-password-1";
const BACKUP_CODES = ["e2eB1-aaaaa", "e2eB2-bbbbb"];

const emailOf = (person: Person) => `e2e-2fa-${person}@pi-dash.test`;

/** A custom role of the spec's own, so turning its requirement on gates no one else. */
const CUSTOM_ROLE = { id: "e2e_2fa_custom", name: "E2E Two-Factor Custom" };

async function setup(person: Person) {
  if (person === "custom") {
    await db
      .insert(roleTable)
      .values({ ...CUSTOM_ROLE, isSystem: false, requiresTwoFactor: false })
      .onConflictDoUpdate({
        set: { requiresTwoFactor: false },
        target: roleTable.id,
      });
  }
  const email = emailOf(person);
  await db.delete(user).where(eq(user.email, email));
  const created = await auth.api.createUser({
    body: { email, name: `E2E Two-Factor ${person}`, password: PASSWORD },
  });
  const userId = created.user.id;
  const { emailVerified = true, isActive = true, role } = PEOPLE[person];
  await db
    .update(user)
    .set({ emailVerified, isActive, role })
    .where(eq(user.id, userId));
  await ensureCurrentConsent(userId);
  if (PEOPLE[person].twoFactor) {
    await enableTwoFactor(userId, { backupCodes: BACKUP_CODES });
  }
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET is required to sign verification links"
    );
  }
  return {
    backupCodes: BACKUP_CODES,
    email,
    password: PASSWORD,
    userId,
    verificationToken: await createEmailVerificationToken(secret, email),
  };
}

/**
 * The person's account flags, session count and the audit rows naming them
 * or their role.
 */
async function state(person: Person) {
  const [row] = await db
    .select({
      emailVerified: user.emailVerified,
      id: user.id,
      isActive: user.isActive,
      role: user.role,
      twoFactorEnabled: user.twoFactorEnabled,
    })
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
    .where(
      or(
        and(eq(auditLog.targetType, "user"), eq(auditLog.targetId, row.id)),
        and(
          eq(auditLog.targetType, "role"),
          eq(auditLog.targetId, row.role ?? "")
        )
      )
    )
    .orderBy(desc(auditLog.attemptedAt));
  const [sessions] = await db
    .select({ total: count() })
    .from(session)
    .where(eq(session.userId, row.id));
  return {
    audits,
    emailVerified: row.emailVerified,
    isActive: row.isActive,
    sessions: sessions?.total ?? 0,
    twoFactorEnabled: row.twoFactorEnabled,
  };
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
