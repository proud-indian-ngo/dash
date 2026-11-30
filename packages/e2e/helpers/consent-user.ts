import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { loadConsentState, recordConsents } from "@pi-dash/db/queries/consent";
import { user } from "@pi-dash/db/schema/auth";
import { team, teamMember } from "@pi-dash/db/schema/team";
import { teamEvent, teamEventMember } from "@pi-dash/db/schema/team-event";
import { whatsappGroup } from "@pi-dash/db/schema/whatsapp-group";
import { eq } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

/**
 * A volunteer on a team with its own WhatsApp group, one per spec so they
 * run in parallel. Setup recreates them each run.
 *
 * - `prompt`: no consent on file, like everyone who signed up before the
 *   notice existed.
 * - `expired-ban`: agreed to everything, under a temporary ban that has
 *   already expired, so their next sign-in lifts it.
 * - `photos`: agreed to everything but never asked about photos, and a
 *   member of an event.
 */
const VOLUNTEERS = {
  "expired-ban": {
    email: "e2e-consent-expired-ban@pi-dash.test",
    phone: "+919876500220",
    team: "E2E Consent Ban Team",
  },
  photos: {
    email: "e2e-consent-photos@pi-dash.test",
    phone: "+919876500221",
    team: "E2E Consent Photos Team",
  },
  prompt: {
    email: "e2e-consent-prompt@pi-dash.test",
    phone: "+919876500219",
    team: "E2E Consent Team",
  },
} as const;
type Variant = keyof typeof VOLUNTEERS;
const PASSWORD = "E2E-consent-password-1";

async function cleanup(variant: Variant) {
  const volunteer = VOLUNTEERS[variant];
  await db.delete(teamEvent).where(eq(teamEvent.name, volunteer.team));
  await db.delete(user).where(eq(user.email, volunteer.email));
  await db.delete(team).where(eq(team.name, volunteer.team));
  await db.delete(whatsappGroup).where(eq(whatsappGroup.name, volunteer.team));
}

async function setup(variant: Variant) {
  const volunteer = VOLUNTEERS[variant];
  await cleanup(variant);
  const created = await auth.api.createUser({
    body: {
      email: volunteer.email,
      name: "E2E Consent Volunteer",
      password: PASSWORD,
    },
  });
  const userId = created.user.id;
  await db
    .update(user)
    .set({
      emailVerified: true,
      isActive: true,
      phone: volunteer.phone,
      role: "volunteer",
    })
    .where(eq(user.id, userId));
  const now = new Date();
  // A new JID each run: the fake GoWA keeps every add and removal, so an
  // earlier run's can't satisfy this one.
  const groupJid = `e2e-${variant}-${now.getTime()}@g.us`;
  const groupId = uuidv7();
  const teamId = uuidv7();
  await db.insert(whatsappGroup).values({
    createdAt: now,
    id: groupId,
    jid: groupJid,
    name: volunteer.team,
    updatedAt: now,
  });
  await db.insert(team).values({
    createdAt: now,
    id: teamId,
    name: volunteer.team,
    updatedAt: now,
    whatsappGroupId: groupId,
  });
  await db.insert(teamMember).values({
    id: uuidv7(),
    joinedAt: now,
    teamId,
    userId,
  });
  let eventId: string | undefined;
  if (variant === "photos") {
    await recordConsents({
      answers: {
        account: true,
        age_18_plus: true,
        analytics: false,
        whatsapp_groups: false,
      },
      channel: "sign_up",
      userId,
    });
    eventId = uuidv7();
    await db.insert(teamEvent).values({
      createdAt: now,
      createdBy: userId,
      endTime: new Date(now.getTime() + 2 * 60 * 60 * 1000),
      id: eventId,
      isPublic: false,
      name: volunteer.team,
      startTime: new Date(now.getTime() + 60 * 60 * 1000),
      teamId,
      updatedAt: now,
    });
    await db.insert(teamEventMember).values({
      addedAt: now,
      eventId,
      id: uuidv7(),
      userId,
    });
  }
  if (variant === "expired-ban") {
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
    await db
      .update(user)
      .set({
        banExpires: new Date(now.getTime() - 60 * 60 * 1000),
        banned: true,
        banReason: "E2E temporary ban",
      })
      .where(eq(user.id, userId));
  }
  return {
    email: volunteer.email,
    eventId,
    groupJid,
    password: PASSWORD,
    phone: volunteer.phone,
  };
}

async function consents(variant: Variant) {
  const record = await db.query.user.findFirst({
    columns: { id: true },
    where: eq(user.email, VOLUNTEERS[variant].email),
  });
  if (!record) {
    throw new Error("The consent volunteer doesn't exist");
  }
  return loadConsentState(record.id);
}

async function banned(variant: Variant) {
  const record = await db.query.user.findFirst({
    columns: { banned: true },
    where: eq(user.email, VOLUNTEERS[variant].email),
  });
  return { banned: record?.banned ?? null };
}

const [action, variantArg] = process.argv.slice(2);
if (!(variantArg && variantArg in VOLUNTEERS)) {
  throw new Error(`Unknown consent fixture volunteer: ${variantArg ?? ""}`);
}
const variant = variantArg as Variant;
let result: unknown;
if (action === "setup") {
  result = await setup(variant);
} else if (action === "consents") {
  result = await consents(variant);
} else if (action === "banned") {
  result = await banned(variant);
} else if (action === "cleanup") {
  await cleanup(variant);
  result = { cleaned: true };
} else {
  throw new Error(`Unsupported consent fixture action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
