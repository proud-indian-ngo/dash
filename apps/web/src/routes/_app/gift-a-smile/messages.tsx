import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import { GIFT_MESSAGE_FLAG_LABELS } from "@pi-dash/shared/gift-a-smile";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { GiftListPage } from "@/components/gift-a-smile/gift-list-page";
import { GiftTextDialog } from "@/components/gift-a-smile/gift-text-dialog";
import {
  asActionResult,
  useGiftCampaign,
} from "@/components/gift-a-smile/use-gift-campaign";
import { useGiftList } from "@/components/gift-a-smile/use-gift-list";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { decideGiftMessage, listGiftMessages } from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import type { GiftMessageRow } from "@/lib/gift-a-smile/fulfilment";

export const Route = createFileRoute("/_app/gift-a-smile/messages")({
  component: GiftMessagesRoute,
  head: () => ({
    meta: [{ title: `Messages | ${env.VITE_APP_NAME}` }],
  }),
});

function GiftMessagesRoute() {
  const { state } = useGiftCampaign();
  const load = useServerFn(listGiftMessages);
  const decide = useServerFn(decideGiftMessage);
  const list = useGiftList<GiftMessageRow>("giftMessages.load", state, load);
  const [editing, setEditing] = useState<GiftMessageRow | null>(null);
  const [approving, setApproving] = useState<string | null>(null);

  const approve = useEventCallback(async (row: GiftMessageRow) => {
    setApproving(row.wishId);
    const result = await asActionResult("giftMessage.approve", () =>
      decide({
        data: { action: "approve", basketId: row.basketId, wishId: row.wishId },
      })
    );
    setApproving(null);
    if (result.type === "error") {
      toast.error("Couldn't approve the Message", {
        description: result.error?.message,
      });
      return;
    }
    toast.success("Message approved");
    list.reload();
  });
  const dropAction = useConfirmAction<GiftMessageRow>({
    onConfirm: (row) =>
      asActionResult("giftMessage.drop", () =>
        decide({
          data: { action: "drop", basketId: row.basketId, wishId: row.wishId },
        })
      ),
    onError: (message) =>
      toast.error("Couldn't drop the Message", { description: message }),
    onSuccess: () => {
      toast.success("Message dropped");
      list.reload();
    },
  });
  const handleDropOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      dropAction.cancel();
    }
  });
  const handleEditOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      setEditing(null);
    }
  });
  const saveEdit = useEventCallback(async (text: string) => {
    if (editing) {
      await decide({
        data: {
          action: "edit",
          basketId: editing.basketId,
          text,
          wishId: editing.wishId,
        },
      });
    }
  });

  return (
    <GiftListPage
      description="What donors wrote for a child's Card. Nothing prints until a coordinator approves it; a dropped Message becomes the standard greeting."
      empty="No Messages are waiting."
      failed={list.failed}
      isEmpty={list.rows.length === 0}
      isLoading={list.isLoading}
      onRetry={list.reload}
      title="Messages"
    >
      <ul className="grid gap-3">
        {list.rows.map((row) => (
          <li
            className="rounded-lg border p-4"
            data-testid="gift-message"
            key={`${row.basketId}:${row.wishId}`}
          >
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">
                {row.firstName}, {row.age}
              </span>
              <span className="text-muted-foreground">
                {row.item} · {row.neighbourhood}
              </span>
              {row.flags.map((flag) => (
                <StatusBadge key={flag} tone="warning">
                  {GIFT_MESSAGE_FLAG_LABELS[flag]}
                </StatusBadge>
              ))}
            </div>
            <p className="mt-3 text-sm whitespace-pre-wrap">
              {row.text ||
                "No Message. The typed sign-off below needs approving."}
            </p>
            <p className="text-muted-foreground mt-1 text-sm">{row.signOff}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                disabled={approving === row.wishId}
                onClick={() => approve(row)}
                size="sm"
                type="button"
              >
                Approve
              </Button>
              <Button
                onClick={() => setEditing(row)}
                size="sm"
                type="button"
                variant="outline"
              >
                Edit
              </Button>
              <Button
                onClick={() => dropAction.trigger(row)}
                size="sm"
                type="button"
                variant="outline"
              >
                Drop
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <GiftTextDialog
        description="The Card carries these words in place of what the donor wrote."
        errorTitle="Couldn't save the Message"
        initial={editing?.text ?? ""}
        label="Message"
        maxLength={200}
        onOpenChange={handleEditOpenChange}
        onSaved={list.reload}
        open={editing !== null}
        required
        save={saveEdit}
        submitLabel="Save and approve"
        successMessage="Message saved and approved"
        title="Edit Message"
      />
      <ConfirmDialog
        confirmLabel="Drop Message"
        description={`${dropAction.payload?.firstName ?? "The child"}'s Card carries the standard greeting instead. The donor is not told.`}
        loading={dropAction.isLoading}
        loadingLabel="Dropping..."
        onConfirm={dropAction.confirm}
        onOpenChange={handleDropOpenChange}
        open={dropAction.isOpen}
        title="Drop Message"
      />
    </GiftListPage>
  );
}
