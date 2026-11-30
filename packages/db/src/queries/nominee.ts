import { eq } from "drizzle-orm";

import { db } from "..";
import { nominee } from "../schema/private/nominee";

export interface Nominee {
  contact: string;
  name: string;
  relationship: string;
}

export async function loadNominee(userId: string): Promise<Nominee | null> {
  const [row] = await db
    .select({
      contact: nominee.contact,
      name: nominee.name,
      relationship: nominee.relationship,
    })
    .from(nominee)
    .where(eq(nominee.userId, userId));
  return row ?? null;
}

/** Names, replaces or (with null) removes a person's nominee. */
export async function saveNominee(
  userId: string,
  value: Nominee | null
): Promise<void> {
  if (!value) {
    await db.delete(nominee).where(eq(nominee.userId, userId));
    return;
  }
  const row = { ...value, updatedAt: new Date() };
  await db
    .insert(nominee)
    .values({ ...row, userId })
    .onConflictDoUpdate({ set: row, target: nominee.userId });
}
