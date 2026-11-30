import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { loadConsentState } from "@pi-dash/db/queries/consent";
import { user } from "@pi-dash/db/schema/auth";
import { eq } from "drizzle-orm";

/**
 * A volunteer with no consent on file, like everyone who signed up before
 * the notice existed. Setup recreates them, so each run starts unanswered.
 */
const CONSENT_USER = {
  email: "e2e-consent-prompt@pi-dash.test",
  password: "E2E-consent-password-1",
};

async function cleanup() {
  await db.delete(user).where(eq(user.email, CONSENT_USER.email));
}

async function setup() {
  await cleanup();
  const created = await auth.api.createUser({
    body: { ...CONSENT_USER, name: "E2E Consent Volunteer" },
  });
  await db
    .update(user)
    .set({ emailVerified: true, isActive: true, role: "volunteer" })
    .where(eq(user.id, created.user.id));
  return CONSENT_USER;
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
