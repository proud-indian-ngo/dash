import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { GiftListPage } from "@/components/gift-a-smile/gift-list-page";
import {
  asActionResult,
  useGiftCampaign,
} from "@/components/gift-a-smile/use-gift-campaign";
import { useGiftList } from "@/components/gift-a-smile/use-gift-list";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import {
  getGiftHandoverList,
  markGiftHandedOver,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import type { GiftHandoverRow } from "@/lib/gift-a-smile/fulfilment";

export const Route = createFileRoute("/_app/gift-a-smile/handover")({
  component: GiftHandoverRoute,
  head: () => ({
    meta: [{ title: `Handover | ${env.VITE_APP_NAME}` }],
  }),
});

function GiftHandoverRoute() {
  const { reload: reloadCampaign, state } = useGiftCampaign();
  const campaign = state.kind === "ready" ? state.campaign : null;
  const load = useServerFn(getGiftHandoverList);
  const handOver = useServerFn(markGiftHandedOver);
  const list = useGiftList<GiftHandoverRow>("giftHandover.load", state, load);

  const handoverAction = useConfirmAction<GiftHandoverRow>({
    onConfirm: (row) =>
      asActionResult("giftHandover.mark", () =>
        handOver({
          data: {
            campaignId: campaign?.id ?? "",
            neighbourhood: row.neighbourhood,
          },
        })
      ),
    onError: (message) =>
      toast.error("Couldn't mark the handover", { description: message }),
    onSuccess: () => {
      toast.success("Marked Handed over");
      list.reload();
      reloadCampaign();
    },
  });
  const handleOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      handoverAction.cancel();
    }
  });
  const closed = campaign?.status === "closed";

  return (
    <GiftListPage
      description="One line per Neighbourhood: print its Cards, then mark it Handed over once every gift is with the centre. A gift for a child who is away stays with the centre and counts as Handed over."
      empty="No Wishes to hand over yet."
      failed={list.failed}
      isEmpty={list.rows.length === 0}
      isLoading={list.isLoading}
      onRetry={list.reload}
      title="Handover"
    >
      <ul className="divide-y rounded-lg border">
        {list.rows.map((row) => {
          const done = row.handedOver === row.total;
          return (
            <li
              className="flex flex-wrap items-center gap-3 px-4 py-3"
              data-testid="gift-handover-row"
              key={row.neighbourhood}
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">{row.neighbourhood}</p>
                <p className="text-muted-foreground text-sm">
                  {row.total} {row.total === 1 ? "gift" : "gifts"} ·{" "}
                  {row.bought} bought · {row.notBought} not bought ·{" "}
                  {row.handedOver} handed over
                </p>
              </div>
              {done ? (
                <StatusBadge tone="success">Handed over</StatusBadge>
              ) : null}
              {campaign ? (
                <Button
                  nativeButton={false}
                  render={
                    // biome-ignore lint/a11y/useAnchorContent: Button supplies the content
                    <a
                      download
                      href={`/api/gift-cards?campaignId=${campaign.id}&neighbourhood=${encodeURIComponent(row.neighbourhood)}`}
                    />
                  }
                  size="sm"
                  variant="outline"
                >
                  Cards
                </Button>
              ) : null}
              {closed && !done ? (
                <Button
                  disabled={row.notBought > 0}
                  onClick={() => handoverAction.trigger(row)}
                  size="sm"
                  type="button"
                >
                  Mark handed over
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {campaign && !closed && campaign.status !== "handed_over" ? (
        <p className="text-muted-foreground mt-3 text-sm">
          The handover starts once the wishlist is closed.
        </p>
      ) : null}
      <ConfirmDialog
        confirmLabel="Mark handed over"
        description={`Every bought gift in ${handoverAction.payload?.neighbourhood ?? "this Neighbourhood"} becomes Handed over. This can't be undone.`}
        loading={handoverAction.isLoading}
        loadingLabel="Saving..."
        onConfirm={handoverAction.confirm}
        onOpenChange={handleOpenChange}
        open={handoverAction.isOpen}
        title="Mark handed over?"
        variant="default"
      />
    </GiftListPage>
  );
}
