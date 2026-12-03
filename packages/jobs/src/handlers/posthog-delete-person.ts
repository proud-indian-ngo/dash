import { env } from "@pi-dash/env/server";
import { createRequestLogger } from "evlog";

import type { PostHogDeletePersonPayload } from "../enqueue";
import { createNotifyHandler } from "./create-handler";

/**
 * Deletes the PostHog person whose distinct ID is the user ID, and queues
 * deletion of their events. PostHog answers 202 with no person found for
 * someone it never saw, so that counts as done. Any other failure throws,
 * and pg-boss retries.
 */
export async function deletePostHogPerson({
  userId,
}: PostHogDeletePersonPayload) {
  const log = createRequestLogger({
    method: "JOB",
    path: "posthog-delete-person",
  });
  log.set({ userId });
  const apiKey = env.POSTHOG_PERSONAL_API_KEY;
  const projectId = env.POSTHOG_PROJECT_ID;
  if (!(apiKey && projectId)) {
    log.set({ event: "posthog_deletion_not_configured" });
    log.warn("PostHog personal API key not configured, skipping deletion");
    log.emit();
    return;
  }

  const res = await fetch(
    `${env.POSTHOG_APP_HOST}/api/projects/${projectId}/persons/bulk_delete/`,
    {
      body: JSON.stringify({ delete_events: true, distinct_ids: [userId] }),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      method: "POST",
    }
  );
  if (!res.ok) {
    throw new Error(
      `PostHog bulk_delete failed: ${res.status} ${await res.text()}`
    );
  }
  const summary = (await res.json()) as { persons_found?: number };
  log.set({
    event: "posthog_person_deleted",
    personsFound: summary.persons_found,
  });
  log.emit();
}

export const handlePostHogDeletePerson =
  createNotifyHandler<PostHogDeletePersonPayload>(
    "posthog-delete-person",
    async () => deletePostHogPerson
  );
