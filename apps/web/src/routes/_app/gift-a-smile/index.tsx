import {
  Delete02Icon,
  Edit02Icon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import {
  GIFT_CAMPAIGN_STATUS_LABELS,
  type GiftCampaignStatus,
  publicCampaignStatus,
  WISH_STATE_LABELS,
  wishStateValues,
} from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { useState } from "react";
import { toast } from "sonner";

import { CampaignFormDialog } from "@/components/gift-a-smile/campaign-form-dialog";
import { GiftNav } from "@/components/gift-a-smile/gift-nav";
import { ItemFormDialog } from "@/components/gift-a-smile/item-form-dialog";
import { PhotosSection } from "@/components/gift-a-smile/photos-section";
import { ResultsFormDialog } from "@/components/gift-a-smile/results-form-dialog";
import {
  asActionResult,
  useGiftCampaign,
} from "@/components/gift-a-smile/use-gift-campaign";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { SectionListSkeleton } from "@/components/shared/page-skeleton";
import {
  DetailsCard,
  DetailsRow,
  RecordDetailLayout,
  RecordSection,
} from "@/components/shared/record-detail";
import { ResponsiveActionMenu } from "@/components/shared/responsive-action-menu";
import { RowActionsButton } from "@/components/shared/row-actions-button";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import { StatsCards } from "@/components/stats/stats-cards";
import {
  closeGiftCampaign,
  deleteGiftItem,
  sendGiftDeliveryNotes,
  setGiftWishlistOpen,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { DATE, DATE_TIME } from "@/lib/date-formats";
import type { GiftCampaignView, GiftItemView } from "@/lib/gift-a-smile/schema";

export const Route = createFileRoute("/_app/gift-a-smile/")({
  component: GiftCampaignRoute,
  head: () => ({
    meta: [{ title: `Gift a Smile | ${env.VITE_APP_NAME}` }],
  }),
});

const DESCRIPTION =
  "The season's wishlist: its dates, the gifts children chose from and how many Wishes are at each stage.";

const STATUS_TONE: Record<GiftCampaignStatus, StatusTone> = {
  closed: "neutral",
  draft: "warning",
  handed_over: "success",
  open: "info",
};

/** The stored status, or what the website shows when the dates say otherwise. */
function statusLabel(campaign: GiftCampaignView, now: number): string {
  const live = publicCampaignStatus(campaign, now);
  if (campaign.status === "open" && live === "draft") {
    return "Opens on its date";
  }
  if (campaign.status === "open" && live === "closed") {
    return "Past its closing time";
  }
  return GIFT_CAMPAIGN_STATUS_LABELS[campaign.status];
}

function ItemList({
  canEdit,
  items,
  onDelete,
  onEdit,
}: {
  canEdit: boolean;
  items: GiftItemView[];
  onDelete: (item: GiftItemView) => void;
  onEdit: (item: GiftItemView) => void;
}) {
  if (items.length === 0) {
    return (
      <p className="text-muted-foreground rounded-lg border px-4 py-6 text-sm">
        No Items yet. Add the gifts children chose from before importing the
        sheet: a row whose Item is not listed here is flagged.
      </p>
    );
  }
  return (
    <ul className="divide-y rounded-lg border">
      {items.map((item) => (
        <li
          className="flex min-h-11 items-center gap-3 px-4 py-1.5 text-sm"
          key={item.id}
        >
          <span className="min-w-0 flex-1 truncate font-medium">
            {item.name}
          </span>
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {item.wishCount} {item.wishCount === 1 ? "Wish" : "Wishes"}
          </span>
          <span className="font-mono tabular-nums">
            {formatPaise(item.pricePaise)}
          </span>
          {canEdit ? (
            <ResponsiveActionMenu
              actions={[
                {
                  icon: Edit02Icon,
                  id: "edit",
                  label: "Edit",
                  onSelect: () => onEdit(item),
                },
                {
                  destructive: true,
                  group: "destructive",
                  icon: Delete02Icon,
                  id: "delete",
                  label: "Delete",
                  onSelect: () => onDelete(item),
                },
              ]}
              title={`${item.name} actions`}
              trigger={<RowActionsButton />}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function ResultsSection({
  campaign,
  onChanged,
}: {
  campaign: GiftCampaignView;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const sendNotes = useServerFn(sendGiftDeliveryNotes);
  const noteAction = useConfirmAction<string>({
    onConfirm: (campaignId) =>
      asActionResult("giftCampaign.deliveryNote", () =>
        sendNotes({ data: { campaignId } })
      ),
    onError: (message) =>
      toast.error("Couldn't send the delivery note", { description: message }),
    onSuccess: () => {
      toast.success("Delivery note queued for the donors who are due it");
      onChanged();
    },
  });
  const startPublish = useEventCallback(() => setOpen(true));
  const handleNoteOpenChange = useEventCallback((next: boolean) => {
    if (!next) {
      noteAction.cancel();
    }
  });
  const published = campaign.resultsPublishedAt !== null;
  const approvedPhotos = campaign.photos.filter(
    (photo) => photo.approved
  ).length;

  return (
    <RecordSection
      action={
        <Button
          onClick={startPublish}
          size="sm"
          type="button"
          variant="outline"
        >
          {published ? "Edit results" : "Publish results"}
        </Button>
      }
      title="Results"
    >
      <div className="grid gap-3 rounded-lg border px-4 py-4 text-sm">
        {published ? (
          <p>
            Published on{" "}
            {format(new Date(campaign.resultsPublishedAt ?? 0), DATE_TIME)} with{" "}
            {approvedPhotos} approved{" "}
            {approvedPhotos === 1 ? "photo" : "photos"}.
          </p>
        ) : (
          <p className="text-muted-foreground">
            Publishing puts the season's totals and the approved group photos on
            the website.
          </p>
        )}
        {campaign.deliveryNoteSentAt === null ? (
          <div>
            <Button
              disabled={!published}
              onClick={() => noteAction.trigger(campaign.id)}
              size="sm"
              type="button"
            >
              Send delivery note
            </Button>
          </div>
        ) : (
          <p>
            Delivery note sent on{" "}
            {format(new Date(campaign.deliveryNoteSentAt), DATE_TIME)}.
          </p>
        )}
      </div>
      <ResultsFormDialog
        campaign={campaign}
        onOpenChange={setOpen}
        onSaved={onChanged}
        open={open}
      />
      <ConfirmDialog
        confirmLabel="Send delivery note"
        description="Every donor whose payment was kept gets one email saying the gifts were handed over, with the link to the photos. It is sent once."
        loading={noteAction.isLoading}
        loadingLabel="Sending..."
        onConfirm={noteAction.confirm}
        onOpenChange={handleNoteOpenChange}
        open={noteAction.isOpen}
        title="Send the delivery note?"
        variant="default"
      />
    </RecordSection>
  );
}

function CampaignBody({
  campaign,
  onChanged,
}: {
  campaign: GiftCampaignView;
  onChanged: () => void;
}) {
  const [itemOpen, setItemOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<GiftItemView | null>(null);
  const removeItem = useServerFn(deleteGiftItem);
  const canEditItems =
    campaign.status === "draft" || campaign.status === "open";

  const deleteAction = useConfirmAction<GiftItemView>({
    onConfirm: (item) =>
      asActionResult("giftItem.delete", () =>
        removeItem({ data: { campaignId: campaign.id, itemId: item.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't delete the Item", { description: message }),
    onSuccess: () => {
      toast.success("Item deleted");
      onChanged();
    },
  });
  const addItem = useEventCallback(() => {
    setEditingItem(null);
    setItemOpen(true);
  });
  const editItem = useEventCallback((item: GiftItemView) => {
    setEditingItem(item);
    setItemOpen(true);
  });
  const handleDeleteOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      deleteAction.cancel();
    }
  });
  const total = wishStateValues.reduce(
    (sum, state) => sum + campaign.wishCounts[state],
    0
  );

  return (
    <>
      <StatsCards
        className="mt-4"
        items={[
          { label: "Wishes", value: total },
          ...wishStateValues.map((state) => ({
            label: WISH_STATE_LABELS[state],
            value: campaign.wishCounts[state],
          })),
        ]}
      />
      <div className="mt-6">
        <RecordDetailLayout
          aside={
            <DetailsCard>
              <DetailsRow label="Short name">{campaign.slug}</DetailsRow>
              <DetailsRow label="Opens">
                {format(new Date(campaign.opensAt), DATE_TIME)}
              </DetailsRow>
              <DetailsRow label="Closes">
                {format(new Date(campaign.closesAt), DATE_TIME)}
              </DetailsRow>
              <DetailsRow label="Handover">
                {campaign.handoverDates.length === 0
                  ? "Not set yet"
                  : campaign.handoverDates
                      .map((day) => format(new Date(`${day}T00:00:00`), DATE))
                      .join(", ")}
              </DetailsRow>
            </DetailsCard>
          }
        >
          <RecordSection
            action={
              canEditItems ? (
                <Button
                  onClick={addItem}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <HugeiconsIcon
                    className="size-4"
                    icon={PlusSignIcon}
                    strokeWidth={2}
                  />
                  Add Item
                </Button>
              ) : null
            }
            title="Items"
          >
            <ItemList
              canEdit={canEditItems}
              items={campaign.items}
              onDelete={deleteAction.trigger}
              onEdit={editItem}
            />
          </RecordSection>
          {campaign.status === "closed" || campaign.status === "handed_over" ? (
            <PhotosSection campaign={campaign} onChanged={onChanged} />
          ) : null}
          {campaign.status === "handed_over" ? (
            <ResultsSection campaign={campaign} onChanged={onChanged} />
          ) : null}
        </RecordDetailLayout>
      </div>
      <ItemFormDialog
        campaignId={campaign.id}
        item={editingItem}
        onOpenChange={setItemOpen}
        onSaved={onChanged}
        open={itemOpen}
      />
      <ConfirmDialog
        confirmLabel="Delete Item"
        description={`This removes ${deleteAction.payload?.name ?? "the Item"} from the Campaign's list. An Item that Wishes use can't be deleted.`}
        loading={deleteAction.isLoading}
        loadingLabel="Deleting..."
        onConfirm={deleteAction.confirm}
        onOpenChange={handleDeleteOpenChange}
        open={deleteAction.isOpen}
        title="Delete Item"
      />
    </>
  );
}

function GiftCampaignRoute() {
  const { reload, state } = useGiftCampaign();
  const [formOpen, setFormOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const setOpen = useServerFn(setGiftWishlistOpen);
  const campaign = state.kind === "ready" ? state.campaign : null;
  // A finished season stays on show until the next one is created.
  const canCreate =
    state.kind === "ready" &&
    (campaign === null || campaign.status === "handed_over");

  const openAction = useConfirmAction<{ campaignId: string; open: boolean }>({
    onConfirm: (data) =>
      asActionResult("giftCampaign.setOpen", () => setOpen({ data })),
    onError: (message) =>
      toast.error("Couldn't change the wishlist", { description: message }),
    onSuccess: () => {
      toast.success("Wishlist updated");
      reload();
    },
  });
  const close = useServerFn(closeGiftCampaign);
  const closeAction = useConfirmAction<string>({
    onConfirm: (campaignId) =>
      asActionResult("giftCampaign.close", () =>
        close({ data: { campaignId } })
      ),
    onError: (message) =>
      toast.error("Couldn't close the wishlist", { description: message }),
    onSuccess: () => {
      toast.success("Wishlist closed");
      reload();
    },
  });
  const handleCloseOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      closeAction.cancel();
    }
  });
  const startCreate = useEventCallback(() => {
    setCreating(true);
    setFormOpen(true);
  });
  const startEdit = useEventCallback(() => {
    setCreating(false);
    setFormOpen(true);
  });
  const handleOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      openAction.cancel();
    }
  });
  const opening = openAction.payload?.open ?? true;

  let actions: React.ReactNode = null;
  if (canCreate) {
    actions = (
      <Button onClick={startCreate} type="button">
        <HugeiconsIcon className="size-4" icon={PlusSignIcon} strokeWidth={2} />
        New Campaign
      </Button>
    );
  } else if (campaign) {
    actions = (
      <>
        {campaign.status === "draft" ? (
          <Button
            onClick={() =>
              openAction.trigger({ campaignId: campaign.id, open: true })
            }
            type="button"
          >
            Open wishlist
          </Button>
        ) : null}
        {campaign.status === "open" ? (
          <Button
            onClick={() =>
              openAction.trigger({ campaignId: campaign.id, open: false })
            }
            type="button"
            variant="outline"
          >
            Back to draft
          </Button>
        ) : null}
        {campaign.status === "open" ? (
          <Button
            onClick={() => closeAction.trigger(campaign.id)}
            type="button"
            variant="outline"
          >
            Close wishlist
          </Button>
        ) : null}
        <Button onClick={startEdit} type="button" variant="outline">
          <HugeiconsIcon className="size-4" icon={Edit02Icon} strokeWidth={2} />
          Edit Campaign
        </Button>
      </>
    );
  }

  let body: React.ReactNode;
  if (state.kind === "loading") {
    body = (
      <div className="mt-6">
        <SectionListSkeleton />
      </div>
    );
  } else if (state.kind === "error") {
    body = (
      <div
        className="border-destructive/40 bg-destructive/5 mt-6 flex flex-col items-start gap-3 rounded-md border p-4"
        role="alert"
      >
        <p className="font-medium">Couldn't load the Campaign</p>
        <Button onClick={reload} size="sm" type="button" variant="outline">
          Retry
        </Button>
      </div>
    );
  } else if (campaign) {
    body = <CampaignBody campaign={campaign} onChanged={reload} />;
  } else {
    body = (
      <p className="text-muted-foreground mt-6 rounded-lg border px-4 py-6 text-sm">
        No Campaign yet. Create this season's Campaign to set its dates, list
        the Items and import the Wishes.
      </p>
    );
  }

  return (
    <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
      <PageHeader
        actions={actions}
        badge={
          campaign ? (
            <StatusBadge tone={STATUS_TONE[campaign.status]}>
              {statusLabel(campaign, Date.now())}
            </StatusBadge>
          ) : null
        }
        description={DESCRIPTION}
        title={campaign?.title ?? "Gift a Smile"}
      />
      <GiftNav />
      {body}
      <CampaignFormDialog
        campaign={creating ? null : campaign}
        onOpenChange={setFormOpen}
        onSaved={reload}
        open={formOpen}
      />
      <ConfirmDialog
        confirmLabel={opening ? "Open wishlist" : "Back to draft"}
        description={
          opening
            ? "The website shows the Wishes from the opening time and donors can pay for them. The sheet can no longer be imported; Wishes are added and corrected one at a time."
            : "The website stops showing the Wishes. This works only while no donor has picked one."
        }
        loading={openAction.isLoading}
        loadingLabel="Saving..."
        onConfirm={openAction.confirm}
        onOpenChange={handleOpenChange}
        open={openAction.isOpen}
        title={
          opening ? "Open the wishlist?" : "Take the wishlist back to draft?"
        }
        variant="default"
      />
      <ConfirmDialog
        confirmLabel="Close wishlist"
        description="Donors can no longer pay. Every Wish nobody paid for becomes Covered, so every child still gets their gift, and the buying list is final. This can't be undone."
        loading={closeAction.isLoading}
        loadingLabel="Closing..."
        onConfirm={closeAction.confirm}
        onOpenChange={handleCloseOpenChange}
        open={closeAction.isOpen}
        title="Close the wishlist?"
        variant="default"
      />
    </div>
  );
}
