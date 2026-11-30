import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { loadConsentState } from "@pi-dash/db/queries/consent";
import { user } from "@pi-dash/db/schema/auth";
import { team, teamMember } from "@pi-dash/db/schema/team";
import { whatsappGroup } from "@pi-dash/db/schema/whatsapp-group";
import { eq } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

/**
 * A volunteer with no consent on file, like everyone who signed up before
 * the notice existed, on a team with its own WhatsApp group. Setup recreates
 * them, so each run starts unanswered.
 */
const CONSENT_USER = {
  email: "e2e-consent-prompt@pi-dash.test",
  password: "E2E-consent-password-1",
};
const PHONE = "+919876500219";
const TEAM_NAME = "E2E Consent Team";

async function cleanup() {
  await db.delete(user).where(eq(user.email, CONSENT_USER.email));
  await db.delete(team).where(eq(team.name, TEAM_NAME));
  await db.delete(whatsappGroup).where(eq(whatsappGroup.name, TEAM_NAME));
}

async function setup() {
  await cleanup();
  const created = await auth.api.createUser({
    body: { ...CONSENT_USER, name: "E2E Consent Volunteer" },
  });
  await db
    .update(user)
    .set({
      emailVerified: true,
      isActive: true,
      phone: PHONE,
      role: "volunteer",
    })
    .where(eq(user.id, created.user.id));
  const now = new Date();
  // A new JID each run: the fake GoWA keeps every removal, so an earlier
  // run's removal can't satisfy this one.
  const groupJid = `e2e-consent-team-${now.getTime()}@g.us`;
  const groupId = uuidv7();
  const teamId = uuidv7();
  await db.insert(whatsappGroup).values({
    createdAt: now,
    id: groupId,
    jid: groupJid,
    name: TEAM_NAME,
    updatedAt: now,
  });
  await db.insert(team).values({
    createdAt: now,
    id: teamId,
    name: TEAM_NAME,
    updatedAt: now,
    whatsappGroupId: groupId,
  });
  await db.insert(teamMember).values({
    id: uuidv7(),
    joinedAt: now,
    teamId,
    userId: created.user.id,
  });
  return { ...CONSENT_USER, groupJid, phone: PHONE };
}

async function consents() {
  const record = await db.query.user.findFirst({
    columns: { id: true },
    where: eq(user.email, CONSENT_USER.email),
  });
  if (!record) {
    throw new Error("The consent volunteer doesn't exist");
  }
  return loadConsentState(record.id);
}

const [action] = process.argv.slice(2);
let result: unknown;
if (action === "setup") {
  result = await setup();
} else if (action === "consents") {
  result = await consents();
} else if (action === "cleanup") {
  await cleanup();
  result = { cleaned: true };
} else {
  throw new Error(`Unsupported consent fixture action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
