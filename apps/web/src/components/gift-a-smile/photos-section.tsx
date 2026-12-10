import {
  CheckmarkCircle02Icon,
  Delete02Icon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { asActionResult } from "@/components/gift-a-smile/use-gift-campaign";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { RecordSection } from "@/components/shared/record-detail";
import { ResponsiveActionMenu } from "@/components/shared/responsive-action-menu";
import { RowActionsButton } from "@/components/shared/row-actions-button";
import { StatusBadge } from "@/components/shared/status-badge";
import {
  addGiftPhoto,
  approveGiftPhoto,
  deleteGiftPhoto,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import type { GiftCampaignView } from "@/lib/gift-a-smile/schema";

import { ImageUploadDialog } from "./image-upload-dialog";

type Photo = GiftCampaignView["photos"][number];

/** Handover group photos: uploaded, checked by a coordinator, then public with the results. */
export function PhotosSection({
  campaign,
  onChanged,
}: {
  campaign: GiftCampaignView;
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const add = useServerFn(addGiftPhoto);
  const approve = useServerFn(approveGiftPhoto);
  const remove = useServerFn(deleteGiftPhoto);
  const approveAction = useConfirmAction<Photo>({
    onConfirm: (photo) =>
      asActionResult("giftPhoto.approve", () =>
        approve({ data: { id: photo.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't approve the photo", { description: message }),
    onSuccess: () => {
      toast.success("Photo approved");
      onChanged();
    },
  });
  const deleteAction = useConfirmAction<Photo>({
    onConfirm: (photo) =>
      asActionResult("giftPhoto.delete", () =>
        remove({ data: { id: photo.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't delete the photo", { description: message }),
    onSuccess: () => {
      toast.success("Photo deleted");
      onChanged();
    },
  });
  const save = useEventCallback((key: string, alt: string) =>
    add({ data: { alt, campaignId: campaign.id, key } })
  );
  const startAdding = useEventCallback(() => setAdding(true));
  const closeApprove = useEventCallback((open: boolean) => {
    if (!open) {
      approveAction.cancel();
    }
  });
  const closeDelete = useEventCallback((open: boolean) => {
    if (!open) {
      deleteAction.cancel();
    }
  });

  return (
    <RecordSection
      action={
        <Button
          disabled={campaign.photos.length >= 12}
          onClick={startAdding}
          size="sm"
          type="button"
          variant="outline"
        >
          <HugeiconsIcon className="size-4" icon={PlusSignIcon} />
          Add photo
        </Button>
      }
      title="Photos"
    >
      {campaign.photos.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border px-4 py-4 text-sm">
          Group photos of the handover days. Each one goes on the website with
          the results once a coordinator has checked it.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {campaign.photos.map((photo) => (
            <li className="flex items-center gap-3 px-4 py-3" key={photo.id}>
              <img
                alt={photo.alt}
                className="size-14 shrink-0 rounded-md object-cover"
                height={56}
                src={photo.url}
                width={56}
              />
              <p className="min-w-0 flex-1 text-sm">{photo.alt}</p>
              <StatusBadge tone={photo.approved ? "success" : "warning"}>
                {photo.approved ? "Approved" : "Waiting for a check"}
              </StatusBadge>
              <ResponsiveActionMenu
                actions={[
                  ...(photo.approved
                    ? []
                    : [
                        {
                          icon: CheckmarkCircle02Icon,
                          id: "approve",
                          label: "Approve",
                          onSelect: () => approveAction.trigger(photo),
                        },
                      ]),
                  {
                    destructive: true,
                    group: "destructive",
                    icon: Delete02Icon,
                    id: "delete",
                    label: "Delete",
                    onSelect: () => deleteAction.trigger(photo),
                  },
                ]}
                title={`${photo.alt} actions`}
                trigger={<RowActionsButton />}
              />
            </li>
          ))}
        </ul>
      )}
      <ImageUploadDialog
        describe={{
          help: "The website's description of the photo, for example Children with their gifts on the first handover day. Never a child's name.",
          label: "What the photo shows",
        }}
        description="A group photo only, with no one child picked out. It stays off the website until a coordinator approves it."
        onOpenChange={setAdding}
        onSaved={onChanged}
        open={adding}
        save={save}
        submitLabel="Add photo"
        title="Add photo"
      />
      <ConfirmDialog
        confirmLabel="Approve"
        description="Approve only a group photo in which no one child is picked out, and whose description names no child. Approved photos go on the website with the results."
        loading={approveAction.isLoading}
        loadingLabel="Approving..."
        onConfirm={approveAction.confirm}
        onOpenChange={closeApprove}
        open={approveAction.isOpen}
        title="Approve this photo?"
        variant="default"
      />
      <ConfirmDialog
        confirmLabel="Delete"
        description="The photo leaves the dashboard and, within a few minutes, the website."
        loading={deleteAction.isLoading}
        loadingLabel="Deleting..."
        onConfirm={deleteAction.confirm}
        onOpenChange={closeDelete}
        open={deleteAction.isOpen}
        title="Delete this photo?"
      />
    </RecordSection>
  );
}
