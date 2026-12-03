import { eq } from "drizzle-orm";

import { db } from "..";
import { ALWAYS_TWO_FACTOR_ROLE } from "../permissions";
import { role } from "../schema/permission";

/**
 * Every request's session gate reads this, so the set is cached like
 * resolvePermissions: per process, for up to CACHE_TTL_MS after a change
 * made on another instance.
 */
const CACHE_TTL_MS = 60_000;
let cached: { expiresAt: number; roles: Set<string> } | null = null;

/** Whether holders of this role must turn on two-factor before using the dashboard. */
export async function roleRequiresTwoFactor(roleId: string): Promise<boolean> {
  if (roleId === ALWAYS_TWO_FACTOR_ROLE) {
    return true;
  }
  if (!cached || cached.expiresAt <= Date.now()) {
    const rows = await db
      .select({ id: role.id })
      .from(role)
      .where(eq(role.requiresTwoFactor, true));
    cached = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      roles: new Set(rows.map((row) => row.id)),
    };
  }
  return cached.roles.has(roleId);
}

/** Drops the cached set after a role's requirement changes. */
export function invalidateTwoFactorRoleCache(): void {
  cached = null;
}
