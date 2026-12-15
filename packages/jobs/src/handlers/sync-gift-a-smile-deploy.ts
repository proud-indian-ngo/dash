import { getPublicGiftSource } from "@pi-dash/db/queries/public-gift-a-smile";
import { env } from "@pi-dash/env/server";
import { buildGiftFeed } from "@pi-dash/shared/gift-a-smile";
import { createRequestLogger } from "evlog";
import type { Job } from "pg-boss";

import {
  createPublicEventsDeployCheck,
  postWebsiteDispatch,
} from "./sync-public-events-deploy";

// The website's deploy workflow listens for this dispatch.
const WEBSITE_DISPATCH_EVENT = "gift-a-smile-changed";

/**
 * Rebuilds proudindian.ngo when the Gift a Smile feed changes: a Wish added,
 * corrected or withdrawn, the Campaign's dates or title, or the Campaign
 * opening or closing on the hour. A Wish being held or funded is not in the
 * feed, so a payment never triggers a build. Same check as the events feed:
 * the first run after a restart always dispatches.
 */
const checkGiftASmileDeploy = createPublicEventsDeployCheck({
  fetchEvents: async () => {
    const source = await getPublicGiftSource(env.BETTER_AUTH_URL);
    return buildGiftFeed(source.campaign, source.wishes, Date.now());
  },
  postHook: (token) =>
    postWebsiteDispatch(token, fetch, WEBSITE_DISPATCH_EVENT),
  token: env.WEBSITE_DISPATCH_TOKEN,
});

export async function handleSyncGiftASmileDeploy(_jobs: Job[]): Promise<void> {
  const log = createRequestLogger({
    method: "JOB",
    path: "sync-gift-a-smile-deploy",
  });
  try {
    log.set({ result: await checkGiftASmileDeploy() });
  } catch (error) {
    log.error(error instanceof Error ? error : String(error));
    throw error;
  } finally {
    log.emit();
  }
}
