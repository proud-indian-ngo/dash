import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import { GIFT_REFUND_PERMISSION } from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { log } from "evlog";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { GiftNav } from "@/components/gift-a-smile/gift-nav";
import {
  asActionResult,
  useGiftCampaign,
} from "@/components/gift-a-smile/use-gift-campaign";
import { WishFormDialog } from "@/components/gift-a-smile/wish-form-dialog";
import { WishesTable } from "@/components/gift-a-smile/wishes-table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { useApp } from "@/context/app-context";
import {
  listGiftWishes,
  refundGiftWish,
  withdrawGiftWish,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import type { GiftWishRow } from "@/lib/gift-a-smile/schema";

export const Route = createFileRoute("/_app/gift-a-smile/wishes")({
  component: GiftWishesRoute,
  head: () => ({
    meta: [{ title: `Wishes | ${env.VITE_APP_NAME}` }],
  }),
});

function GiftWishesRoute() {
  const { reload: reloadCampaign, state } = useGiftCampaign();
  const campaign = state.kind === "ready" ? state.campaign : null;
  const campaignId = campaign?.id ?? null;
  const loadWishes = useServerFn(listGiftWishes);
  const withdraw = useServerFn(withdrawGiftWish);
  const [rows, setRows] = useState<GiftWishRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [version, setVersion] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GiftWishRow | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: version re-fetches after a change
  useEffect(() => {
    if (state.kind !== "ready") {
      return;
    }
    if (!campaignId) {
      setRows([]);
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setLoadError(false);
    loadWishes({ data: { campaignId } })
      .then((result) => {
        if (!cancelled) {
          setRows(result);
        }
      })
      .catch((error: unknown) => {
        log.error({
          action: "giftWishes.load",
          caughtError: error instanceof Error ? error.message : String(error),
          component: "GiftWishesRoute",
        });
        if (!cancelled) {
          setLoadError(true);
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
  }, [campaignId, loadWishes, state.kind, version]);

  // Item counts on the Campaign follow the Wishes, so both reload together.
  const reload = useEventCallback(() => {
    setVersion((n) => n + 1);
    reloadCampaign();
  });
  const withdrawAction = useConfirmAction<GiftWishRow>({
    onConfirm: (wish) =>
      asActionResult("giftWish.withdraw", () =>
        withdraw({ data: { wishId: wish.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't withdraw the Wish", { description: message }),
    onSuccess: () => {
      toast.success("Wish withdrawn");
      reload();
    },
  });
  const { hasPermission } = useApp();
  const refund = useServerFn(refundGiftWish);
  const refundAction = useConfirmAction<GiftWishRow>({
    onConfirm: (wish) =>
      asActionResult("giftWish.refund", () =>
        refund({ data: { wishId: wish.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't refund the Wish", { description: message }),
    onSuccess: () => {
      toast.success("Refund sent");
      reload();
    },
  });
  const handleRefundOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      refundAction.cancel();
    }
  });
  const startAdd = useEventCallback(() => {
    setEditing(null);
    setFormOpen(true);
  });
  const startCorrect = useEventCallback((wish: GiftWishRow) => {
    setEditing(wish);
    setFormOpen(true);
  });
  const handleWithdrawOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      withdrawAction.cancel();
    }
  });
  const canAdd =
    campaign !== null &&
    (campaign.status === "draft" || campaign.status === "open");
  const failed = state.kind === "error" || loadError;

  return (
    <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
      <PageHeader
        actions={
          canAdd ? (
            <Button onClick={startAdd} type="button">
              <HugeiconsIcon
                className="size-4"
                icon={PlusSignIcon}
                strokeWidth={2}
              />
              Add Wish
            </Button>
          ) : null
        }
        description="Every child's Wish this season. The website shows only the age, Neighbourhood, Item and price; names and centres stay here."
        title="Wishes"
      />
      <GiftNav />
      <div className="mt-4">
        {failed ? (
          <div
            className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-3 rounded-md border p-4"
            role="alert"
          >
            <p className="font-medium">Couldn't load the Wishes</p>
            <Button onClick={reload} size="sm" type="button" variant="outline">
              Retry
            </Button>
          </div>
        ) : (
          <WishesTable
            data={rows}
            isLoading={state.kind === "loading" || isLoading}
            onCorrect={startCorrect}
            onRefund={
              hasPermission(GIFT_REFUND_PERMISSION)
                ? refundAction.trigger
                : undefined
            }
            onWithdraw={withdrawAction.trigger}
          />
        )}
      </div>
      {campaign ? (
        <WishFormDialog
          campaign={campaign}
          onOpenChange={setFormOpen}
          onSaved={reload}
          open={formOpen}
          wish={editing}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel="Withdraw Wish"
        description={`${withdrawAction.payload?.fullName ?? "This child"}'s Wish comes off the website and out of every count. It can't be put back; add the Wish again if this was a mistake.`}
        loading={withdrawAction.isLoading}
        loadingLabel="Withdrawing..."
        onConfirm={withdrawAction.confirm}
        onOpenChange={handleWithdrawOpenChange}
        open={withdrawAction.isOpen}
        title="Withdraw Wish"
      />
      <ConfirmDialog
        confirmLabel="Refund"
        description={`${formatPaise(refundAction.payload?.pricePaise ?? 0)} goes back to the donor of ${refundAction.payload?.fullName ?? "this child"}'s Wish through Razorpay, and the donor is emailed. The Wish becomes Available again while the wishlist is open and the gift is not bought; otherwise it is Covered.`}
        loading={refundAction.isLoading}
        loadingLabel="Refunding..."
        onConfirm={refundAction.confirm}
        onOpenChange={handleRefundOpenChange}
        open={refundAction.isOpen}
        title="Refund this Wish?"
      />
    </div>
  );
}
