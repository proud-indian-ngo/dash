import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { log } from "evlog";
import { useEffect, useState } from "react";

import type { CampaignLoad } from "@/components/gift-a-smile/use-gift-campaign";

/**
 * One Gift a Smile list read from the server for the current Campaign, with
 * a reload for after a change. `load` must be stable (a `useServerFn`).
 */
export function useGiftList<T>(
  action: string,
  state: CampaignLoad,
  load: (input: { data: { campaignId: string } }) => Promise<T[]>
) {
  const [rows, setRows] = useState<T[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const ready = state.kind === "ready";
  const campaignId = ready ? (state.campaign?.id ?? null) : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: version re-fetches after a change
  useEffect(() => {
    if (!ready) {
      return;
    }
    if (!campaignId) {
      setRows([]);
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setFailed(false);
    load({ data: { campaignId } })
      .then((result) => {
        if (!cancelled) {
          setRows(result);
        }
      })
      .catch((error: unknown) => {
        log.error({
          action,
          caughtError: error instanceof Error ? error.message : String(error),
          component: "useGiftList",
        });
        if (!cancelled) {
          setFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [action, campaignId, load, ready, version]);

  const reload = useEventCallback(() => setVersion((n) => n + 1));
  return {
    failed: failed || state.kind === "error",
    isLoading: isLoading || state.kind === "loading",
    reload,
    rows,
  };
}
