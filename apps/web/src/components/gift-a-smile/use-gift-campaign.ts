import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { useServerFn } from "@tanstack/react-start";
import { log } from "evlog";
import { useEffect, useState } from "react";

import { getGiftCampaign } from "@/functions/gift-a-smile";
import type { GiftCampaignView } from "@/lib/gift-a-smile/schema";

export type CampaignLoad =
  | { kind: "error" }
  | { kind: "loading" }
  | { campaign: GiftCampaignView | null; kind: "ready" };

/** The current Campaign, read from the server, with a reload for after a save. */
export function useGiftCampaign() {
  const load = useServerFn(getGiftCampaign);
  const [state, setState] = useState<CampaignLoad>({ kind: "loading" });
  const [version, setVersion] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: version re-fetches after a save
  useEffect(() => {
    let cancelled = false;
    load()
      .then((campaign) => {
        if (!cancelled) {
          setState({ campaign, kind: "ready" });
        }
      })
      .catch((error: unknown) => {
        log.error({
          action: "giftCampaign.load",
          caughtError: error instanceof Error ? error.message : String(error),
          component: "useGiftCampaign",
        });
        if (!cancelled) {
          setState({ kind: "error" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [load, version]);

  const reload = useEventCallback(() => setVersion((n) => n + 1));
  return { reload, state };
}

/** Runs a server function for `useConfirmAction`, which wants a result, not a throw. */
export async function asActionResult(
  action: string,
  run: () => Promise<unknown>
): Promise<{ error?: { message: string }; type: "error" | "success" }> {
  try {
    await run();
    return { type: "success" };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Something went wrong";
    log.error({ action, caughtError: message, component: "GiftASmile" });
    return { error: { message }, type: "error" };
  }
}
