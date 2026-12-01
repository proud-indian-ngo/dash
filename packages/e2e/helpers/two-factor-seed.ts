import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { user } from "@pi-dash/db/schema/auth";
import { twoFactor } from "@pi-dash/db/schema/private/two-factor";
import { symmetricEncrypt } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { uuidv7 } from "uuidv7";

import { E2E_TOTP_SECRET } from "./two-factor-secret";

/**
 * Turns on two-factor for a fixture user with a known secret and backup
 * codes, encrypted the way Better Auth's plugin stores them.
 */
export async function enableTwoFactor(
  userId: string,
  { backupCodes = [] as string[], secret = E2E_TOTP_SECRET } = {}
): Promise<void> {
  const { secretConfig } = await auth.$context;
  const values = {
    backupCodes: await symmetricEncrypt({
      data: JSON.stringify(backupCodes),
      key: secretConfig,
    }),
    failedVerificationCount: 0,
    lockedUntil: null,
    secret: await symmetricEncrypt({ data: secret, key: secretConfig }),
    verified: true,
  };
  await db
    .insert(twoFactor)
    .values({ ...values, id: uuidv7(), userId })
    .onConflictDoUpdate({ set: values, target: twoFactor.userId });
  await db
    .update(user)
    .set({ twoFactorEnabled: true })
    .where(eq(user.id, userId));
}
