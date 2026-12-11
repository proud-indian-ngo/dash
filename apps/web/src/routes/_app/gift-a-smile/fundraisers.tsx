import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import {
  GIFT_FUNDRAISER_STATUS_LABELS,
  type GiftFundraiserStatus,
} from "@pi-dash/shared/gift-a-smile";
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
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import {
  decideGiftFundraiser,
  listGiftFundraisers,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import type { GiftFundraiserRow } from "@/lib/gift-a-smile/fundraisers";

export const Route = createFileRoute("/_app/gift-a-smile/fundraisers")({
  component: GiftFundraisersRoute,
  head: () => ({
    meta: [{ title: `Fundraisers | ${env.VITE_APP_NAME}` }],
  }),
});

type Action = "approve" | "approve_edit" | "close" | "reject_edit";

const TONE: Record<GiftFundraiserStatus, StatusTone> = {
  closed: "neutral",
  live: "success",
  pending: "warning",
  unconfirmed: "neutral",
};

const DONE: Record<Action, string> = {
  approve: "Fundraiser approved",
  approve_edit: "Edit approved",
  close: "Fundraiser closed",
  reject_edit: "Edit discarded",
};

function GiftFundraisersRoute() {
  const { state } = useGiftCampaign();
  const load = useServerFn(listGiftFundraisers);
  const decide = useServerFn(decideGiftFundraiser);
  const list = useGiftList<GiftFundraiserRow>(
    "giftFundraisers.load",
    state,
    load
  );

  const run = useEventCallback(
    async (row: GiftFundraiserRow, action: Action) => {
      const result = await asActionResult(`giftFundraiser.${action}`, () =>
        decide({ data: { action, id: row.id, readAt: row.updatedAt } })
      );
      if (result.type === "error") {
        toast.error("Couldn't update the Fundraiser", {
          description: result.error?.message,
        });
        // A refusal may mean the organiser changed the words: show them.
        list.reload();
        return;
      }
      toast.success(DONE[action]);
      list.reload();
    }
  );
  const closeAction = useConfirmAction<GiftFundraiserRow>({
    onConfirm: (row) =>
      asActionResult("giftFundraiser.close", () =>
        decide({
          data: { action: "close", id: row.id, readAt: row.updatedAt },
        })
      ),
    onError: (message) =>
      toast.error("Couldn't close the Fundraiser", { description: message }),
    onSuccess: () => {
      toast.success(DONE.close);
      list.reload();
    },
  });
  const handleCloseOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      closeAction.cancel();
    }
  });

  return (
    <GiftListPage
      description="Pages donors started to gather Wishes from friends. A page goes public only after its organiser confirms their email and a coordinator has read the title and story; an edit to a live page waits the same way."
      empty="No Fundraisers yet."
      failed={list.failed}
      isEmpty={list.rows.length === 0}
      isLoading={list.isLoading}
      onRetry={list.reload}
      title="Fundraisers"
    >
      <ul className="grid gap-3">
        {list.rows.map((row) => (
          <li
            className="rounded-lg border p-4"
            data-testid="gift-fundraiser"
            key={row.id}
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{row.title}</p>
              <StatusBadge tone={TONE[row.status]}>
                {GIFT_FUNDRAISER_STATUS_LABELS[row.status]}
              </StatusBadge>
              <span className="text-muted-foreground font-mono text-xs tabular-nums">
                {row.funded} of {row.goal} Wishes
              </span>
            </div>
            <p className="mt-2 text-sm whitespace-pre-wrap">{row.story}</p>
            <p className="text-muted-foreground mt-2 text-sm">
              {row.organiserName} ·{" "}
              {row.organiserEmail
                ? `${row.organiserEmail} · ${row.organiserPhone ?? ""}`
                : "contact details deleted"}
            </p>
            {row.pendingEdit ? (
              <div className="bg-muted/40 mt-3 rounded-md border p-3 text-sm">
                <p className="text-muted-foreground text-xs">
                  Edit waiting for approval
                </p>
                <p className="mt-1 font-medium">{row.pendingEdit.title}</p>
                <p className="mt-1 whitespace-pre-wrap">
                  {row.pendingEdit.story}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    onClick={() => run(row, "approve_edit")}
                    size="sm"
                    type="button"
                  >
                    Approve edit
                  </Button>
                  <Button
                    onClick={() => run(row, "reject_edit")}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Discard edit
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {row.status === "pending" ? (
                <Button
                  onClick={() => run(row, "approve")}
                  size="sm"
                  type="button"
                >
                  Approve
                </Button>
              ) : null}
              {row.status === "closed" ? null : (
                <Button
                  onClick={() => closeAction.trigger(row)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Close
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        confirmLabel="Close Fundraiser"
        description={`"${closeAction.payload?.title ?? "This Fundraiser"}" stops counting new Wishes and its page shows as ended. This can't be undone.`}
        loading={closeAction.isLoading}
        loadingLabel="Closing..."
        onConfirm={closeAction.confirm}
        onOpenChange={handleCloseOpenChange}
        open={closeAction.isOpen}
        title="Close this Fundraiser?"
      />
    </GiftListPage>
  );
}
