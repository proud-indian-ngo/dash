import { db } from "@pi-dash/db";
import { user } from "@pi-dash/db/schema/auth";
import { eq, sql } from "drizzle-orm";

/**
 * Steps for specs that delete an account: the account's ID before it goes,
 * and how many PostHog deletions were queued for it afterwards.
 */

async function userId(email: string) {
  const found = await db.query.user.findFirst({
    columns: { id: true },
    where: eq(user.email, email),
  });
  if (!found) {
    throw new Error(`No user ${email}`);
  }
  return { id: found.id };
}

async function queued(id: string) {
  const rows = await db.execute<{ total: number }>(
    sql`select count(*)::int as total from pgboss.job
        where name = 'posthog-delete-person' and data->>'userId' = ${id}`
  );
  return { total: rows[0]?.total ?? 0 };
}

const [action, argument] = process.argv.slice(2);
if (!argument) {
  throw new Error("An email or user ID is required");
}
let result: unknown;
if (action === "user-id") {
  result = await userId(argument);
} else if (action === "queued") {
  result = await queued(argument);
} else {
  throw new Error(`Unsupported PostHog deletion action: ${action ?? ""}`);
}
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exit(0);
