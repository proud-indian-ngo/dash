import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { loadConsentState, recordConsents } from "@pi-dash/db/queries/consent";
import { sealSavedAccount } from "@pi-dash/db/queries/payouts";
import { appConfig } from "@pi-dash/db/schema/app-config";
import { account, session, user } from "@pi-dash/db/schema/auth";
import { bankAccount } from "@pi-dash/db/schema/bank-account";
import { eventRsvpPoll, eventRsvpVote } from "@pi-dash/db/schema/event-rsvp";
import {
  kalakritiEdition,
  kalakritiEditionMembership,
} from "@pi-dash/db/schema/kalakriti";
import { consentRecord } from "@pi-dash/db/schema/private/consent";
import { dataRightsRequest } from "@pi-dash/db/schema/private/data-rights";
import { team, teamMember } from "@pi-dash/db/schema/team";
import { teamEvent, teamEventMember } from "@pi-dash/db/schema/team-event";
import { whatsappGroup } from "@pi-dash/db/schema/whatsapp-group";
import { and, eq, inArray, sql } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

/**
 * A volunteer on a team with its own WhatsApp group, one per spec so they
 * run in parallel. Setup recreates them each run.
 *
 * - `prompt`: no consent on file, like everyone who signed up before the
 *   notice existed, and already in the orientation group (as admins and
 *   orientation hosts are).
 * - `expired-ban`: agreed to everything, under a temporary ban that has
 *   already expired, so their next sign-in lifts it.
 * - `photos`: agreed to everything but never asked about photos, and a
 *   member of an event.
 * - `erase`: agreed to everything, with a bank account, a past event they
 *   attended and voted on, an upcoming one, and a Kalakriti volunteer place,
 *   ready to delete their own account.
 * - `old-analytics`: agreed to everything on the first notice, before the
 *   analytics wording changed.
 */
const VOLUNTEERS = {
  erase: {
    email: "e2e-consent-erase@pi-dash.test",
    phone: "+919876500222",
    team: "E2E Consent Erase Team",
  },
  "old-analytics": {
    email: "e2e-consent-old-analytics@pi-dash.test",
    phone: "+919876500225",
    team: "E2E Consent Analytics Team",
  },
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
// Unique to this fixture: editions are one per year.
const ERASE_EDITION_YEAR = 2198;
const ORIENTATION_GROUP = "E2E Consent Orientation";
const ORIENTATION_CONFIG_KEY = "orientation_group_id";

/** An erased volunteer keeps no email, but the request log still names them. */
function erasedUserIds(email: string) {
  return db
    .select({ id: dataRightsRequest.userId })
    .from(dataRightsRequest)
    .where(eq(dataRightsRequest.requesterContact, email));
}

async function cleanup(variant: Variant) {
  const volunteer = VOLUNTEERS[variant];
  if (variant === "erase") {
    await db
      .delete(kalakritiEdition)
      .where(eq(kalakritiEdition.year, ERASE_EDITION_YEAR));
  }
  await db.delete(teamEvent).where(eq(teamEvent.name, volunteer.team));
  await db.delete(user).where(eq(user.email, volunteer.email));
  await db.delete(user).where(inArray(user.id, erasedUserIds(volunteer.email)));
  await db
    .delete(dataRightsRequest)
    .where(eq(dataRightsRequest.requesterContact, volunteer.email));
  await db.delete(team).where(eq(team.name, volunteer.team));
  await db.delete(whatsappGroup).where(eq(whatsappGroup.name, volunteer.team));
  if (variant === "prompt") {
    await db.delete(appConfig).where(
      and(
        eq(appConfig.key, ORIENTATION_CONFIG_KEY),
        inArray(
          appConfig.value,
          db
            .select({ id: sql<string>`${whatsappGroup.id}::text` })
            .from(whatsappGroup)
            .where(eq(whatsappGroup.name, ORIENTATION_GROUP))
        )
      )
    );
    await db
      .delete(whatsappGroup)
      .where(eq(whatsappGroup.name, ORIENTATION_GROUP));
  }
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
  let orientationJid: string | undefined;
  if (variant === "prompt") {
    // The dashboard's orientation group, so a yes can be seen not to leave it.
    orientationJid = `e2e-orientation-${now.getTime()}@g.us`;
    const orientationId = uuidv7();
    await db.insert(whatsappGroup).values({
      createdAt: now,
      id: orientationId,
      jid: orientationJid,
      name: ORIENTATION_GROUP,
      updatedAt: now,
    });
    await db
      .insert(appConfig)
      .values({
        key: ORIENTATION_CONFIG_KEY,
        updatedAt: now,
        value: orientationId,
      })
      .onConflictDoUpdate({
        set: { updatedAt: now, value: orientationId },
        target: appConfig.key,
      });
  }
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
  if (variant === "erase") {
    await recordConsents({
      answers: {
        account: true,
        age_18_plus: true,
        analytics: true,
        photos: true,
        whatsapp_groups: true,
      },
      channel: "sign_up",
      userId,
    });
    const accountId = uuidv7();
    await db.insert(bankAccount).values({
      accountName: "E2E Erase Savings",
      createdAt: now,
      id: accountId,
      ifscCode: "HDFC0001234",
      isDefault: true,
      updatedAt: now,
      userId,
      ...sealSavedAccount(accountId, {
        accountNumber: "123456789012",
        upiId: null,
      }),
    });
    const hour = 60 * 60 * 1000;
    for (const [offset, attendance] of [
      [-48 * hour, "present"],
      [48 * hour, null],
    ] as const) {
      const id = uuidv7();
      await db.insert(teamEvent).values({
        createdAt: now,
        createdBy: userId,
        endTime: new Date(now.getTime() + offset + 2 * hour),
        id,
        isPublic: false,
        name: volunteer.team,
        startTime: new Date(now.getTime() + offset),
        teamId,
        updatedAt: now,
      });
      await db.insert(teamEventMember).values({
        addedAt: now,
        attendance,
        eventId: id,
        id: uuidv7(),
        userId,
      });
      if (attendance) {
        const pollId = uuidv7();
        await db.insert(eventRsvpPoll).values({
          eventId: id,
          id: pollId,
          messageId: `e2e-erase-poll-${now.getTime()}`,
          noOptionHash: "no",
          question: "Coming?",
          sentAt: now,
          targetChatJid: groupJid,
          targetChatSource: "team_group",
          yesOptionHash: "yes",
        });
        await db.insert(eventRsvpVote).values({
          id: uuidv7(),
          phone: volunteer.phone,
          pollId,
          selectedOption: "yes",
          selectedOptionHashes: ["yes"],
          userId,
          votedAt: now,
          voteMessageId: `e2e-erase-vote-${now.getTime()}`,
        });
        const editionId = uuidv7();
        await db.insert(kalakritiEdition).values({
          ageCutoffDate: `${ERASE_EDITION_YEAR}-06-30`,
          brandingKey: "erase-e2e",
          createdAt: now,
          createdBy: userId,
          eventDate: `${ERASE_EDITION_YEAR}-11-21`,
          id: editionId,
          name: `Erase ${ERASE_EDITION_YEAR}`,
          plannedRegistrationCloseAt: now,
          teamEventId: id,
          updatedAt: now,
          year: ERASE_EDITION_YEAR,
        });
        await db.insert(kalakritiEditionMembership).values({
          createdAt: now,
          editionId,
          id: uuidv7(),
          kind: "volunteer",
          snapshotEmail: volunteer.email,
          snapshotName: "E2E Consent Volunteer",
          snapshotPhone: volunteer.phone,
          updatedAt: now,
          userId,
        });
      }
    }
  }
  if (variant === "old-analytics") {
    // The first notice's version, before analytics named clicks and scrolls.
    await db.insert(consentRecord).values(
      (
        [
          "account",
          "age_18_plus",
          "analytics",
          "photos",
          "whatsapp_groups",
        ] as const
      ).map((purpose) => ({
        channel: "sign_up" as const,
        granted: true,
        id: uuidv7(),
        noticeVersion: "2026-12-01",
        purpose,
        recordedAt: now,
        userId,
      }))
    );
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
    orientationJid,
    password: PASSWORD,
    phone: volunteer.phone,
  };
}

/**
 * The states of the volunteer's default-group jobs as an oriented volunteer
 * (an unoriented one may run when the account is created).
 */
async function defaultGroupJobs(variant: Variant) {
  const rows = await db.execute<{ state: string }>(
    sql`select j.state from pgboss.job j
        join "user" u on u.id = j.data->>'userId'
        where j.name = 'whatsapp-manage-orientation'
          and j.data->>'isOriented' = 'true'
          and u.email = ${VOLUNTEERS[variant].email}`
  );
  return rows.map((row) => row.state);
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

/** What is left of the erased volunteer, found through the request log. */
async function erased(variant: Variant) {
  const [request] = await db
    .select({
      kind: dataRightsRequest.kind,
      status: dataRightsRequest.status,
      userId: dataRightsRequest.userId,
    })
    .from(dataRightsRequest)
    .where(
      and(
        eq(dataRightsRequest.requesterContact, VOLUNTEERS[variant].email),
        eq(dataRightsRequest.kind, "erasure")
      )
    );
  if (!request?.userId) {
    return { request: request ?? null };
  }
  const userId = request.userId;
  const [row] = await db
    .select({
      banned: user.banned,
      email: user.email,
      name: user.name,
      phone: user.phone,
    })
    .from(user)
    .where(eq(user.id, userId));
  const events = await db
    .select({
      attendance: teamEventMember.attendance,
      startTime: teamEvent.startTime,
    })
    .from(teamEventMember)
    .innerJoin(teamEvent, eq(teamEvent.id, teamEventMember.eventId))
    .where(eq(teamEventMember.userId, userId));
  const count = async (
    table:
      | typeof bankAccount
      | typeof eventRsvpVote
      | typeof session
      | typeof account
      | typeof teamMember
  ) =>
    (
      await db
        .select({ id: table.id })
        .from(table)
        .where(eq(table.userId, userId))
    ).length;
  const kalakriti = await db
    .select({
      email: kalakritiEditionMembership.snapshotEmail,
      name: kalakritiEditionMembership.snapshotName,
      phone: kalakritiEditionMembership.snapshotPhone,
    })
    .from(kalakritiEditionMembership)
    .where(eq(kalakritiEditionMembership.userId, userId));
  return {
    bankAccounts: await count(bankAccount),
    consents: await loadConsentState(userId),
    kalakriti,
    rsvpVotes: await count(eventRsvpVote),
    events: events.map((event) => ({
      attendance: event.attendance,
      past: event.startTime.getTime() < Date.now(),
    })),
    logins: await count(account),
    request: { kind: request.kind, status: request.status },
    sessions: await count(session),
    teams: await count(teamMember),
    user: {
      ...row,
      emailIsPlaceholder: row?.email.endsWith("@deleted.invalid"),
    },
  };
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
} else if (action === "erased") {
  result = await erased(variant);
} else if (action === "default-group-jobs") {
  result = await defaultGroupJobs(variant);
} else if (action === "banned") {
  result = await banned(variant);
} else if (action === "cleanup") {
  await cleanup(variant);
  result = { cleaned: true };
} else {
  throw new Error(`Unsupported consent fixture action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
