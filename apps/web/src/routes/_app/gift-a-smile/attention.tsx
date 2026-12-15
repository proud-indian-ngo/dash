import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import {
  GIFT_ATTENTION_KIND_LABELS,
  GIFT_REFUND_PERMISSION,
} from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { useState } from "react";
import { toast } from "sonner";

import { AssignWishesDialog } from "@/components/gift-a-smile/assign-wishes-dialog";
import { GiftListPage } from "@/components/gift-a-smile/gift-list-page";
import {
  asActionResult,
  useGiftCampaign,
} from "@/components/gift-a-smile/use-gift-campaign";
import { useGiftList } from "@/components/gift-a-smile/use-gift-list";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { useApp } from "@/context/app-context";
import {
  checkGiftPaymentsNow,
  keepGiftAttention,
  listGiftAttention,
  listGiftWishes,
  refundGiftAttention,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { DATE_TIME } from "@/lib/date-formats";
import type { GiftAttentionRow } from "@/lib/gift-a-smile/attention";
import type { GiftWishRow } from "@/lib/gift-a-smile/schema";

export const Route = createFileRoute("/_app/gift-a-smile/attention")({
  component: GiftAttentionRoute,
  head: () => ({
    meta: [{ title: `Needs attention | ${env.VITE_APP_NAME}` }],
  }),
});

function GiftAttentionRoute() {
  const { state } = useGiftCampaign();
  const { hasPermission } = useApp();
  const canRefund = hasPermission(GIFT_REFUND_PERMISSION);
  const loadItems = useServerFn(listGiftAttention);
  const load = useEventCallback(() => loadItems());
  const check = useServerFn(checkGiftPaymentsNow);
  const [checking, setChecking] = useState(false);
  const loadWishes = useServerFn(listGiftWishes);
  const keep = useServerFn(keepGiftAttention);
  const refund = useServerFn(refundGiftAttention);
  const list = useGiftList<GiftAttentionRow>("giftAttention.load", state, load);
  const wishes = useGiftList<GiftWishRow>(
    "giftAttention.wishes",
    state,
    loadWishes
  );
  const [assigning, setAssigning] = useState<GiftAttentionRow | null>(null);

  const reload = useEventCallback(() => {
    list.reload();
    wishes.reload();
  });
  const checkNow = useEventCallback(async () => {
    setChecking(true);
    const result = await check().catch((error: unknown) =>
      error instanceof Error ? error : new Error("Something went wrong")
    );
    setChecking(false);
    if (result instanceof Error) {
      toast.error("Couldn't check Razorpay", { description: result.message });
      return;
    }
    toast.success(
      `Razorpay checked: ${result.settled} settled, ${result.listed} need attention`
    );
    reload();
  });
  const keepAction = useConfirmAction<GiftAttentionRow>({
    onConfirm: (row) =>
      asActionResult("giftAttention.keep", () =>
        keep({ data: { id: row.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't keep the donation", { description: message }),
    onSuccess: () => {
      toast.success("Kept as a general donation");
      reload();
    },
  });
  const refundAction = useConfirmAction<GiftAttentionRow>({
    onConfirm: (row) =>
      asActionResult("giftAttention.refund", () =>
        refund({ data: { id: row.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't send the refund", { description: message }),
    onSuccess: () => {
      toast.success("Refund sent");
      reload();
    },
  });
  const handleKeepOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      keepAction.cancel();
    }
  });
  const handleRefundOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      refundAction.cancel();
    }
  });
  const handleAssignOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      setAssigning(null);
    }
  });

  return (
    <GiftListPage
      actions={
        <Button
          disabled={checking}
          onClick={checkNow}
          type="button"
          variant="outline"
        >
          {checking ? "Checking..." : "Check Razorpay now"}
        </Button>
      }
      description="Payments the dashboard could not settle on its own: no Basket, a different amount, or an automatic refund that failed. A coordinator assigns Wishes or keeps the money as a general donation; refunds are for admins and finance."
      empty="Nothing needs attention."
      failed={list.failed}
      isEmpty={list.rows.length === 0}
      isLoading={list.isLoading}
      onRetry={reload}
      title="Needs attention"
    >
      <ul className="divide-y rounded-lg border">
        {list.rows.map((row) => (
          <li
            className="flex flex-wrap items-center gap-3 px-4 py-3"
            data-testid="gift-attention-row"
            key={row.id}
          >
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <span className="font-mono tabular-nums">
                  {formatPaise(row.amountPaise)}
                </span>
                <StatusBadge tone="warning">
                  {GIFT_ATTENTION_KIND_LABELS[row.kind]}
                </StatusBadge>
              </p>
              <p className="text-muted-foreground text-sm">
                <span className="font-mono">{row.paymentId}</span> · since{" "}
                {format(new Date(row.createdAt), DATE_TIME)}
              </p>
            </div>
            {row.kind === "refund_failed" ? null : (
              <>
                {row.hasBasket && row.kind !== "second_payment" ? (
                  <Button
                    onClick={() => setAssigning(row)}
                    size="sm"
                    type="button"
                  >
                    Assign Wishes
                  </Button>
                ) : null}
                <Button
                  onClick={() => keepAction.trigger(row)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Keep as donation
                </Button>
              </>
            )}
            {canRefund ? (
              <Button
                onClick={() => refundAction.trigger(row)}
                size="sm"
                type="button"
                variant="outline"
              >
                {row.kind === "refund_failed" ? "Retry refund" : "Refund"}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <AssignWishesDialog
        item={assigning}
        onDone={reload}
        onOpenChange={handleAssignOpenChange}
        wishes={wishes.rows.filter(
          (wish) => wish.state === "available" && !wish.withdrawn
        )}
      />
      <ConfirmDialog
        confirmLabel="Keep as donation"
        description={`${formatPaise(keepAction.payload?.amountPaise ?? 0)} stays with Proud Indian as a general donation, already recorded under Income. No Wish is funded by it.`}
        loading={keepAction.isLoading}
        loadingLabel="Saving..."
        onConfirm={keepAction.confirm}
        onOpenChange={handleKeepOpenChange}
        open={keepAction.isOpen}
        title="Keep as a general donation?"
        variant="default"
      />
      <ConfirmDialog
        confirmLabel="Refund"
        description={`${formatPaise(refundAction.payload?.amountPaise ?? 0)} goes back to the donor through Razorpay. This can't be undone.`}
        loading={refundAction.isLoading}
        loadingLabel="Refunding..."
        onConfirm={refundAction.confirm}
        onOpenChange={handleRefundOpenChange}
        open={refundAction.isOpen}
        title="Send the refund?"
      />
    </GiftListPage>
  );
}
