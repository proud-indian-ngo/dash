import { db } from "@pi-dash/db";
import { applyRetention } from "@pi-dash/db/queries/retention";
import { auditLog } from "@pi-dash/db/schema/audit-log";
import { session, user } from "@pi-dash/db/schema/auth";
import { dataRightsRequest } from "@pi-dash/db/schema/private/data-rights";
import { eq, like } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

/**
 * Old and recent rows either side of each retention cutoff, tagged so a run
 * finds its own: a session, audit entries on a team, a reimbursement and an
 * erasure, and closed data requests.
 */
const TAG = "e2e-retention";
const DAY = 24 * 60 * 60 * 1000;
const monthsAgo = (months: number) =>
  new Date(Date.now() - months * 30.5 * DAY);

async function cleanup() {
  await db.delete(session).where(like(session.token, `${TAG}-%`));
  await db.delete(auditLog).where(like(auditLog.targetId, `${TAG}-%`));
  await db
    .delete(dataRightsRequest)
    .where(like(dataRightsRequest.requesterName, `${TAG} %`));
}

async function setup() {
  await cleanup();
  const [volunteer] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, process.env.VOLUNTEER_EMAIL ?? ""));
  if (!volunteer) {
    throw new Error("The seeded volunteer doesn't exist");
  }
  for (const [age, months] of [
    ["old", 14],
    ["recent", 2],
  ] as const) {
    const at = monthsAgo(months);
    await db.insert(session).values({
      createdAt: at,
      expiresAt: new Date(at.getTime() + 30 * DAY),
      id: uuidv7(),
      token: `${TAG}-${age}-${Date.now()}`,
      updatedAt: at,
      userId: volunteer.id,
    });
    for (const action of [
      "data_rights.erase",
      "reimbursement.approve",
      "team.update",
    ]) {
      await db.insert(auditLog).values({
        action,
        actorName: "Retention Actor",
        actorRole: "admin",
        actorUserId: volunteer.id,
        attemptedAt: at,
        completedAt: at,
        id: uuidv7(),
        outcome: "success",
        targetId: `${TAG}-${age}-${action}`,
        targetType: action.split(".")[0],
      });
    }
  }
  for (const [age, months] of [
    ["old", 37],
    ["recent", 30],
  ] as const) {
    const at = monthsAgo(months);
    await db.insert(dataRightsRequest).values({
      channel: "email",
      closedAt: at,
      details: null,
      id: uuidv7(),
      kind: "access",
      outcome: "Sent their data",
      receivedAt: at,
      requesterContact: "retention@example.com",
      requesterName: `${TAG} ${age}`,
      status: "done",
    });
  }
  // A request still open stays, however old.
  await db.insert(dataRightsRequest).values({
    channel: "email",
    id: uuidv7(),
    kind: "erasure",
    receivedAt: monthsAgo(40),
    requesterContact: "retention@example.com",
    requesterName: `${TAG} open`,
    status: "open",
  });
}

/** What is left of the tagged rows. */
async function state() {
  const sessions = await db
    .select({ token: session.token })
    .from(session)
    .where(like(session.token, `${TAG}-%`));
  const audit = await db
    .select({ actorName: auditLog.actorName, targetId: auditLog.targetId })
    .from(auditLog)
    .where(like(auditLog.targetId, `${TAG}-%`));
  const requests = await db
    .select({ name: dataRightsRequest.requesterName })
    .from(dataRightsRequest)
    .where(like(dataRightsRequest.requesterName, `${TAG} %`));
  return {
    audit: Object.fromEntries(
      audit.map((row) => [
        (row.targetId ?? "").slice(TAG.length + 1),
        row.actorName,
      ])
    ),
    requests: requests.map((row) => row.name.slice(TAG.length + 1)).sort(),
    sessions: sessions.map((row) => row.token.split("-")[2]).sort(),
  };
}

const [action] = process.argv.slice(2);
let result: unknown;
if (action === "setup") {
  await setup();
  result = await state();
} else if (action === "apply") {
  result = await applyRetention();
} else if (action === "state") {
  result = await state();
} else if (action === "cleanup") {
  await cleanup();
  result = { cleaned: true };
} else {
  throw new Error(`Unsupported retention fixture action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exit(0);
