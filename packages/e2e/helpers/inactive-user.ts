import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { recordConsents } from "@pi-dash/db/queries/consent";
import { session, user } from "@pi-dash/db/schema/auth";
import { accountActivity } from "@pi-dash/db/schema/private/account-activity";
import { team, teamMember } from "@pi-dash/db/schema/team";
import { whatsappGroup } from "@pi-dash/db/schema/whatsapp-group";
import { handleReviewInactiveAccounts } from "@pi-dash/jobs/handlers/review-inactive-accounts";
import { startJobProducer } from "@pi-dash/jobs/producer";
import { eq, inArray } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

/**
 * Two volunteers who joined four years ago and never signed in, on a team
 * with its own WhatsApp group: `goes` stays away and is erased, `stays`
 * signs in after the warning and is kept.
 */
const VOLUNTEERS = {
  goes: { email: "e2e-inactive-goes@pi-dash.test", phone: "+919876500223" },
  stays: { email: "e2e-inactive-stays@pi-dash.test", phone: "+919876500224" },
} as const;
type Variant = keyof typeof VOLUNTEERS;
const TEAM = "E2E Inactive Team";
const PASSWORD = "E2E-inactive-password-1";
const YEAR = 365 * 24 * 60 * 60 * 1000;

async function cleanup(erasedIds: string[]) {
  const emails = Object.values(VOLUNTEERS).map((v) => v.email);
  await db.delete(user).where(inArray(user.email, emails));
  if (erasedIds.length > 0) {
    await db.delete(user).where(inArray(user.id, erasedIds));
  }
  await db.delete(team).where(eq(team.name, TEAM));
  await db.delete(whatsappGroup).where(eq(whatsappGroup.name, TEAM));
}

async function setup() {
  await cleanup([]);
  const now = new Date();
  const groupJid = `e2e-inactive-${now.getTime()}@g.us`;
  const groupId = uuidv7();
  const teamId = uuidv7();
  await db.insert(whatsappGroup).values({
    createdAt: now,
    id: groupId,
    jid: groupJid,
    name: TEAM,
    updatedAt: now,
  });
  await db.insert(team).values({
    createdAt: now,
    id: teamId,
    name: TEAM,
    updatedAt: now,
    whatsappGroupId: groupId,
  });
  const ids: Record<string, string> = {};
  for (const [variant, volunteer] of Object.entries(VOLUNTEERS)) {
    const created = await auth.api.createUser({
      body: {
        email: volunteer.email,
        name: "E2E Inactive",
        password: PASSWORD,
      },
    });
    const userId = created.user.id;
    ids[variant] = userId;
    await db
      .update(user)
      .set({
        createdAt: new Date(now.getTime() - 4 * YEAR),
        emailVerified: true,
        phone: volunteer.phone,
        role: "volunteer",
      })
      .where(eq(user.id, userId));
    await db.delete(session).where(eq(session.userId, userId));
    await recordConsents({
      answers: {
        account: true,
        age_18_plus: true,
        analytics: false,
        photos: false,
        whatsapp_groups: true,
      },
      channel: "sign_up",
      userId,
    });
    await db.insert(teamMember).values({
      id: uuidv7(),
      joinedAt: now,
      teamId,
      userId,
    });
  }
  return { groupJid, ids, password: PASSWORD, ...VOLUNTEERS };
}

/** Moves each warning back past the 30 days it gives. */
async function expireWarnings(ids: string[]) {
  await db
    .update(accountActivity)
    .set({
      inactivityWarnedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
    })
    .where(inArray(accountActivity.userId, ids));
}

async function state(ids: Record<Variant, string>) {
  const result: Record<string, unknown> = {};
  for (const [variant, id] of Object.entries(ids)) {
    const [row] = await db
      .select({ banned: user.banned, email: user.email, name: user.name })
      .from(user)
      .where(eq(user.id, id));
    const [activity] = await db
      .select({
        lastSignInAt: accountActivity.lastSignInAt,
        warnedAt: accountActivity.inactivityWarnedAt,
      })
      .from(accountActivity)
      .where(eq(accountActivity.userId, id));
    const teams = await db
      .select({ id: teamMember.id })
      .from(teamMember)
      .where(eq(teamMember.userId, id));
    result[variant] = {
      banned: row?.banned ?? null,
      erased: row?.email.endsWith("@deleted.invalid") ?? null,
      name: row?.name ?? null,
      signedIn: (activity?.lastSignInAt.getTime() ?? 0) > 0,
      teams: teams.length,
      warned: Boolean(activity?.warnedAt),
    };
  }
  return result;
}

const [action, idsArg] = process.argv.slice(2);
const ids = idsArg ? (JSON.parse(idsArg) as Record<Variant, string>) : null;
let result: unknown;
if (action === "setup") {
  result = await setup();
} else if (action === "review") {
  // The review queues WhatsApp removals for the app's worker to run.
  const producer = await startJobProducer(process.env.DATABASE_URL ?? "");
  await handleReviewInactiveAccounts([]);
  await producer.stop();
  result = { reviewed: true };
} else if (action === "expire-warnings" && ids) {
  await expireWarnings(Object.values(ids));
  result = { expired: true };
} else if (action === "state" && ids) {
  result = await state(ids);
} else if (action === "cleanup") {
  await cleanup(ids ? Object.values(ids) : []);
  result = { cleaned: true };
} else {
  throw new Error(`Unsupported inactive fixture action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exit(0);
