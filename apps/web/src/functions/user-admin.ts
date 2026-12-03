import { auth } from "@pi-dash/auth";
import { db } from "@pi-dash/db";
import { userHasExpensesInBooks } from "@pi-dash/db/ledger/expense-posting";
import type { PermissionId } from "@pi-dash/db/permissions";
import { ADMIN_TIER_ROLES } from "@pi-dash/db/permissions";
import {
  invalidatePermissionCache,
  resolvePermissions,
} from "@pi-dash/db/queries/resolve-permissions";
import {
  notificationTopicPreference,
  user,
  verification,
} from "@pi-dash/db/schema/auth";
import { role } from "@pi-dash/db/schema/permission";
import { twoFactor } from "@pi-dash/db/schema/private/two-factor";
import { enqueue } from "@pi-dash/jobs/enqueue";
import {
  prepareUserDeletedEmail,
  sendUserDeletedEmail,
} from "@pi-dash/notifications/send/user";
import { TOPICS } from "@pi-dash/notifications/topics";
import { withFireAndForgetLog } from "@pi-dash/observability";
import { getAllGroupJidsForUser } from "@pi-dash/whatsapp/groups";
import { getUserPhone } from "@pi-dash/whatsapp/users";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, like, TransactionRollbackError } from "drizzle-orm";
import { createRequestLogger } from "evlog";
import z from "zod";

import { getUserAdminWhatsappSyncPlan } from "@/functions/user-admin-whatsapp";
import { runSessionAuditedAction } from "@/lib/audit";
import { HttpError } from "@/lib/http-error";
import { databaseErrorFields } from "@/lib/safe-errors";
import {
  assertGenericRoleAssignment,
  assertGenericUserManagement,
} from "@/lib/technical-role-policy";
import { authMiddleware } from "@/middleware/auth";

const MIN_PASSWORD_LENGTH = 8;

const BETTER_AUTH_ROLES = ["admin", "volunteer"] as const;
type BetterAuthRole = (typeof BETTER_AUTH_ROLES)[number];

/** Better Auth only understands "admin" | "volunteer". Map admin-tier roles to "admin". */
function toBetterAuthRole(roleId: string): BetterAuthRole {
  if (ADMIN_TIER_ROLES.has(roleId)) {
    return "admin";
  }
  return "volunteer";
}

const roleSchema = z.string().min(1, "Role is required");

const createUserSchema = z.object({
  email: z.email("Invalid email address"),
  emailVerified: z.boolean().default(false),
  isActive: z.boolean().default(true),
  name: z.string().min(2, "Name must be at least 2 characters"),
  password: z.string().min(MIN_PASSWORD_LENGTH),
  phone: z.string().optional(),
  role: roleSchema.default("volunteer"),
});

const updateUserSchema = z.object({
  email: z.email("Invalid email address"),
  emailVerified: z.boolean().optional(),
  isActive: z.boolean().optional(),
  name: z.string().min(2, "Name must be at least 2 characters"),
  phone: z.string().optional(),
  registrationGroup: z.string().trim().max(100).optional(),
  role: roleSchema.optional(),
  userId: z.string().min(1),
});

const setUserPasswordSchema = z.object({
  newPassword: z.string().min(MIN_PASSWORD_LENGTH),
  userId: z.string().min(1),
});

const resetUserTwoFactorSchema = z.object({
  userId: z.string().min(1),
});

const deleteUserSchema = z.object({
  userId: z.string().min(1),
});

const setUserBanSchema = z.object({
  banExpires: z.string().optional(),
  banned: z.boolean(),
  banReason: z.string().optional(),
  userId: z.string().min(1),
});

export type AdminSetUserBanInput = z.infer<typeof setUserBanSchema>;
export type AdminSetUserPasswordInput = z.infer<typeof setUserPasswordSchema>;

interface AdminContext {
  headers: Headers;
  session: Awaited<ReturnType<typeof auth.api.getSession>>;
}

interface AdminContextWithSession extends AdminContext {
  session: NonNullable<AdminContext["session"]>;
}

async function ensurePermission(
  context: AdminContext,
  permissionId: PermissionId
): Promise<AdminContextWithSession> {
  if (!context.session) {
    throw new HttpError(401, "Unauthorized");
  }
  const currentRole = context.session.user.role ?? "unoriented_volunteer";
  const perms = await resolvePermissions(currentRole);
  if (!perms.includes(permissionId)) {
    throw new HttpError(403, "Forbidden");
  }
  return context as AdminContextWithSession;
}

const normalizeOptionalString = (value?: string): string | undefined => {
  if (!value) {
    return;
  }

  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const toBanExpiresInSeconds = (value?: string): number | undefined => {
  const expiresAt = value ? new Date(value) : undefined;

  if (!expiresAt) {
    return;
  }

  const deltaMs = expiresAt.valueOf() - Date.now();
  if (deltaMs <= 0) {
    throw new HttpError(400, "Ban expiry must be in the future");
  }

  return Math.ceil(deltaMs / 1000);
};

const setBanState = async ({
  context,
  userId,
  banned,
  banReason,
  banExpires,
}: {
  context: AdminContext;
  userId: string;
  banned: boolean;
  banReason: string | undefined;
  banExpires: string | undefined;
}): Promise<void> => {
  if (banned) {
    await auth.api.banUser({
      body: {
        banExpiresIn: toBanExpiresInSeconds(banExpires),
        banReason: normalizeOptionalString(banReason),
        userId,
      },
      headers: context.headers,
    });
    return;
  }

  await auth.api.unbanUser({
    body: { userId },
    headers: context.headers,
  });
};

async function assertGenericUserTarget(userId: string): Promise<void> {
  const target = await db
    .select({ role: user.role })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
    .then((rows) => rows[0]);
  if (!target) {
    throw new HttpError(404, "User not found");
  }
  assertGenericUserManagement(target.role);
}

export const createUserAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(createUserSchema)
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "user.create",
        metadata: {
          changedFields: ["emailVerified", "isActive", "name", "phone", "role"],
        },
        target: { type: "user" },
      },
      async () => {
        await ensurePermission(context, "users.create");
        assertGenericRoleAssignment(data.role);

        const normalizedEmail = data.email.toLowerCase();
        const created = await auth.api.createUser({
          body: {
            email: normalizedEmail,
            name: data.name,
            password: data.password,
            role: toBetterAuthRole(data.role),
          },
          headers: context.headers,
        });

        await auth.api.adminUpdateUser({
          body: {
            data: {
              email: normalizedEmail,
              emailVerified: data.emailVerified,
              isActive: data.isActive,
              name: data.name,
              phone: normalizeOptionalString(data.phone),
            },
            userId: created.user.id,
          },
          headers: context.headers,
        });

        await auth.api.setRole({
          body: {
            role: toBetterAuthRole(data.role),
            userId: created.user.id,
          },
          headers: context.headers,
        });

        // Persist the actual custom role ID (Better Auth only stores admin/volunteer)
        await db
          .update(user)
          .set({ role: data.role })
          .where(eq(user.id, created.user.id));

        // Send welcome notification to the new user
        withFireAndForgetLog(
          { handler: "createUser:welcome", userId: created.user.id },
          async () => {
            await enqueue("notify-user-welcome", {
              email: normalizedEmail,
              name: data.name,
              userId: created.user.id,
            });
          }
        );

        // Enqueue orientation WhatsApp group membership if role is unoriented
        if (data.role === "unoriented_volunteer") {
          withFireAndForgetLog(
            { handler: "createUser:orientation", userId: created.user.id },
            async () => {
              await enqueue("whatsapp-manage-orientation", {
                isOriented: false,
                userId: created.user.id,
              });
            }
          );
        }

        return created.user.id;
      },
      undefined,
      // Kalakriti printed-card enrolment checks this row to bind a Volunteer
      // Management Volunteer to the account they just created.
      (userId) => ({ id: userId, type: "user" })
    );
  });

export const updateUserAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(updateUserSchema)
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "user.update",
        metadata: {
          changedFields: [
            ...(data.registrationGroup !== undefined
              ? ["registrationGroup"]
              : []),
            "email",
            "emailVerified",
            "isActive",
            "name",
            "phone",
            "role",
          ],
        },
        target: { id: data.userId, type: "user" },
      },
      async () => {
        await ensurePermission(context, "users.edit");

        // Fetch current user state from the DB to detect actual changes.
        const currentUser = await db
          .select({
            banned: user.banned,
            isActive: user.isActive,
            role: user.role,
          })
          .from(user)
          .where(eq(user.id, data.userId))
          .limit(1)
          .then((rows) => rows[0]);
        if (!currentUser) {
          throw new HttpError(404, "User not found");
        }
        const previousRole = currentUser.role;
        assertGenericUserManagement(previousRole);
        if (data.role) {
          assertGenericRoleAssignment(data.role);
        }

        const normalizedEmail = data.email.toLowerCase();
        await auth.api.adminUpdateUser({
          body: {
            data: {
              email: normalizedEmail,
              emailVerified: data.emailVerified,
              isActive: data.isActive,
              name: data.name,
              phone: normalizeOptionalString(data.phone),
            },
            userId: data.userId,
          },
          headers: context.headers,
        });

        if (data.registrationGroup !== undefined) {
          await db
            .update(user)
            .set({ registrationGroup: data.registrationGroup || null })
            .where(eq(user.id, data.userId));
        }

        if (data.role && data.role !== previousRole) {
          const newRole = data.role;
          await auth.api.setRole({
            body: {
              role: toBetterAuthRole(newRole),
              userId: data.userId,
            },
            headers: context.headers,
          });

          // Persist the actual custom role ID (Better Auth only stores admin/volunteer)
          await db
            .update(user)
            .set({ role: newRole })
            .where(eq(user.id, data.userId));

          // Invalidate permission cache + user sessions so the new role takes effect
          invalidatePermissionCache(newRole);
          invalidatePermissionCache(previousRole);
          await auth.api.revokeUserSessions({
            body: { userId: data.userId },
            headers: context.headers,
          });

          // Look up display name for notification
          const roleRecord = await db
            .select({ name: role.name })
            .from(role)
            .where(eq(role.id, newRole))
            .then((rows) => rows[0]);
          const roleName = roleRecord?.name ?? newRole;
          const changedAt = Date.now();

          // Enqueue role change notification
          withFireAndForgetLog(
            {
              handler: "updateUser:roleChanged",
              newRole: roleName,
              userId: data.userId,
            },
            async () => {
              await enqueue("notify-role-changed", {
                changedAt,
                newRole: roleName,
                userId: data.userId,
              });
            }
          );
        }

        const whatsappSyncPlan = getUserAdminWhatsappSyncPlan({
          currentBanned: currentUser.banned,
          currentIsActive: currentUser.isActive,
          currentRole: currentUser.role,
          nextIsActive: data.isActive,
          nextRole: data.role,
        });

        if (whatsappSyncPlan.shouldRestoreDefaultGroup) {
          withFireAndForgetLog(
            {
              becameActive: whatsappSyncPlan.becameActive,
              handler: "updateUser:defaultGroupMembership",
              isOriented: whatsappSyncPlan.isOriented,
              nextRole: whatsappSyncPlan.effectiveRole,
              previousRole: currentUser.role,
              userId: data.userId,
            },
            async () => {
              await enqueue("whatsapp-manage-orientation", {
                isOriented: whatsappSyncPlan.isOriented,
                joinOnly: !whatsappSyncPlan.promoted,
                userId: data.userId,
              });
            }
          );
        }

        return data.userId;
      }
    );
  });

export const setUserPasswordAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(setUserPasswordSchema)
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "user.password.set",
        metadata: { changedFields: ["password"] },
        target: { id: data.userId, type: "user" },
      },
      async () => {
        await ensurePermission(context, "users.set_password");
        await assertGenericUserTarget(data.userId);

        await auth.api.setUserPassword({
          body: {
            newPassword: data.newPassword,
            userId: data.userId,
          },
          headers: context.headers,
        });
        await auth.api.revokeUserSessions({
          body: { userId: data.userId },
          headers: context.headers,
        });

        const resetAt = Date.now();
        withFireAndForgetLog(
          { handler: "setUserPassword:notify", userId: data.userId },
          async () => {
            await enqueue("notify-password-reset", {
              resetAt,
              userId: data.userId,
            });
          }
        );

        return data.userId;
      }
    );
  });

/**
 * For a lost phone: removes the person's authenticator secret, backup codes
 * and trusted devices, and signs them out everywhere. An admin tier is sent
 * to enrolment at their next log in.
 */
export const resetUserTwoFactorAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(resetUserTwoFactorSchema)
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "user.two_factor.reset",
        metadata: { changedFields: ["twoFactor"] },
        target: { id: data.userId, type: "user" },
      },
      async () => {
        await ensurePermission(context, "users.reset_two_factor");
        await assertGenericUserTarget(data.userId);

        await db.transaction(async (tx) => {
          await tx.delete(twoFactor).where(eq(twoFactor.userId, data.userId));
          await tx
            .update(user)
            .set({ twoFactorEnabled: false })
            .where(eq(user.id, data.userId));
          // Better Auth keeps each trusted device as a verification row.
          await tx
            .delete(verification)
            .where(
              and(
                like(verification.identifier, "trust-device-%"),
                eq(verification.value, data.userId)
              )
            );
        });
        await auth.api.revokeUserSessions({
          body: { userId: data.userId },
          headers: context.headers,
        });

        return data.userId;
      }
    );
  });

/**
 * Tries the delete in a transaction that always rolls back. Records that
 * still reference the user block it, and better-auth's `removeUser` drops
 * their sessions and logins before the user row, so it must not get that far.
 */
async function userDeleteBlocked(userId: string): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(user).where(eq(user.id, userId));
      tx.rollback();
    });
  } catch (error) {
    if (error instanceof TransactionRollbackError) {
      return false;
    }
    // RESTRICT raises 23001; NO ACTION raises 23503.
    const { sqlState } = databaseErrorFields(error);
    if (sqlState === "23001" || sqlState === "23503") {
      return true;
    }
    throw error;
  }
  return false;
}

export const deleteUserAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(deleteUserSchema)
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: "user.delete",
        target: { id: data.userId, type: "user" },
      },
      async () => {
        const authed = await ensurePermission(context, "users.delete");

        if (authed.session.user.id === data.userId) {
          throw new HttpError(409, "You cannot delete your own account");
        }
        await assertGenericUserTarget(data.userId);
        // Their requests and payments would go with the account, and the
        // books would then reverse money that really left the bank.
        if (await userHasExpensesInBooks(db, data.userId)) {
          throw new HttpError(
            409,
            "The books hold expenses this person raised or paid, so the account can't be deleted. Ban it instead."
          );
        }

        // Capture delivery details while the user still exists, but don't send a
        // deletion confirmation until the database delete succeeds.
        const deletionRecipient = await db
          .select({
            email: user.email,
            emailEnabled: notificationTopicPreference.emailEnabled,
          })
          .from(user)
          .leftJoin(
            notificationTopicPreference,
            and(
              eq(notificationTopicPreference.userId, user.id),
              eq(notificationTopicPreference.topicId, TOPICS.ACCOUNT)
            )
          )
          .where(eq(user.id, data.userId))
          .then((rows) => rows[0]);
        const deletionEmail =
          deletionRecipient && deletionRecipient.emailEnabled !== false
            ? await prepareUserDeletedEmail({
                toEmail: deletionRecipient.email,
              }).catch(() => null)
            : null;

        if (await userDeleteBlocked(data.userId)) {
          throw new HttpError(
            409,
            "This person created events, photos, updates or other records, so the account can't be deleted. Ban it instead."
          );
        }

        // Read their groups now: membership rows cascade-delete with the user.
        const [phone, groupJids] = await Promise.all([
          getUserPhone(data.userId),
          getAllGroupJidsForUser(data.userId),
        ]);

        await auth.api.removeUser({
          body: {
            userId: data.userId,
          },
          headers: context.headers,
        });

        // Best-effort: the account is already deleted.
        try {
          await enqueue("posthog-delete-person", { userId: data.userId });
        } catch (caughtError) {
          const log = createRequestLogger({
            method: "POST",
            path: "deleteUser:posthogDeletion",
          });
          log.set({ userId: data.userId });
          log.error(
            caughtError instanceof Error ? caughtError : String(caughtError)
          );
          log.emit();
        }

        try {
          if (phone && groupJids.length > 0) {
            await enqueue("whatsapp-remove-from-all-groups", {
              groupJids,
              phone,
            });
          }
        } catch (caughtError) {
          const log = createRequestLogger({
            method: "POST",
            path: "deleteUser:whatsappRemoval",
          });
          log.set({ userId: data.userId });
          log.error(
            caughtError instanceof Error ? caughtError : String(caughtError)
          );
          log.emit();
        }

        if (deletionEmail) {
          try {
            await sendUserDeletedEmail(deletionEmail);
          } catch {
            // Best-effort: the account is already deleted.
          }
        }

        return data.userId;
      }
    );
  });

export const setUserBanAdmin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(setUserBanSchema)
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    return await runSessionAuditedAction(
      context.session,
      context.headers,
      {
        action: data.banned ? "user.ban" : "user.unban",
        metadata: { changedFields: ["banned", "banExpires", "banReason"] },
        target: { id: data.userId, type: "user" },
      },
      async () => {
        const authed = await ensurePermission(context, "users.ban");

        if (authed.session.user.id === data.userId && data.banned) {
          throw new HttpError(409, "You cannot ban your own account");
        }
        await assertGenericUserTarget(data.userId);

        await setBanState({
          banExpires: data.banExpires,
          banned: data.banned,
          banReason: data.banReason,
          context,
          userId: data.userId,
        });

        // Enqueue ban/unban notification
        if (data.banned) {
          const bannedAt = Date.now();
          withFireAndForgetLog(
            {
              banReason: data.banReason,
              handler: "setUserBan:banned",
              userId: data.userId,
            },
            async () => {
              await enqueue("notify-user-banned", {
                bannedAt,
                reason: data.banReason,
                userId: data.userId,
              });
            }
          );
        } else {
          const unbannedAt = Date.now();
          withFireAndForgetLog(
            { handler: "setUserBan:unbanned", userId: data.userId },
            async () => {
              await enqueue("notify-user-unbanned", {
                unbannedAt,
                userId: data.userId,
              });
            }
          );
        }

        return data.userId;
      }
    );
  });
