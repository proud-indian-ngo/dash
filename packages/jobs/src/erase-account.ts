import { db } from "@pi-dash/db";
import { eraseAccount } from "@pi-dash/db/queries/erase-account";
import { notificationTopicPreference, user } from "@pi-dash/db/schema/auth";
import { env } from "@pi-dash/env/server";
import {
  prepareUserDeletedEmail,
  sendUserDeletedEmail,
} from "@pi-dash/notifications/send/user";
import { TOPICS } from "@pi-dash/notifications/topics";
import { parseAvatarMediaKey } from "@pi-dash/shared/media-url";
import { getAllGroupJidsForUser } from "@pi-dash/whatsapp/groups";
import { and, eq } from "drizzle-orm";
import { createRequestLogger } from "evlog";

import { enqueue } from "./enqueue";

function logFollowUpFailure(
  error: unknown,
  fields: { reason: string; userId: string }
): void {
  const log = createRequestLogger({ method: "JOB", path: "erase-account" });
  log.set(fields);
  log.error(error instanceof Error ? error : String(error));
  log.emit();
}

/**
 * Erases an account (see `eraseAccount`), then, best-effort, takes the
 * person out of their WhatsApp groups, deletes their uploaded avatar and
 * PostHog person, and emails the old address. Returns false when the account doesn't exist.
 */
export async function eraseAccountAndFollowUp(
  userId: string,
  reason: "inactive" | "request"
): Promise<boolean> {
  // Read what the follow-ups need before the details are scrubbed.
  const [person] = await db
    .select({
      email: user.email,
      emailEnabled: notificationTopicPreference.emailEnabled,
      image: user.image,
      name: user.name,
      phone: user.phone,
    })
    .from(user)
    .leftJoin(
      notificationTopicPreference,
      and(
        eq(notificationTopicPreference.userId, user.id),
        eq(notificationTopicPreference.topicId, TOPICS.ACCOUNT)
      )
    )
    .where(eq(user.id, userId));
  if (!person) {
    return false;
  }
  const groupJids = await getAllGroupJidsForUser(userId);
  // Someone deleted for inactivity was warned it would happen, so they're
  // told it did whatever their email choices.
  const email =
    reason === "request" && person.emailEnabled === false
      ? null
      : await prepareUserDeletedEmail({ reason, toEmail: person.email }).catch(
          () => null
        );

  await eraseAccount(
    { email: person.email, id: userId, name: person.name },
    reason
  );

  const avatarKey = person.image
    ? parseAvatarMediaKey(person.image, {
        legacyCdnUrl: env.VITE_CDN_URL,
        userId,
      })
    : null;
  // Best-effort and awaited: the account is already erased, so a failure is
  // logged, not thrown. PostHog goes on its own so a failure there doesn't
  // skip the rest.
  try {
    await enqueue("posthog-delete-person", { userId });
  } catch (error) {
    logFollowUpFailure(error, { reason, userId });
  }
  try {
    if (person.phone && groupJids.length > 0) {
      await enqueue("whatsapp-remove-from-all-groups", {
        groupJids,
        phone: person.phone,
      });
    }
    if (avatarKey) {
      await enqueue("delete-r2-object", {
        mode: "if-unreferenced",
        r2Key: avatarKey,
      });
    }
    if (email) {
      await sendUserDeletedEmail(email);
    }
  } catch (error) {
    logFollowUpFailure(error, { reason, userId });
  }
  return true;
}
