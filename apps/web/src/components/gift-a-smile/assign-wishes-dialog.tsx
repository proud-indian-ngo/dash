import { Button } from "@pi-dash/design-system/components/ui/button";
import { Checkbox } from "@pi-dash/design-system/components/ui/checkbox";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { formatPaise } from "@pi-dash/shared/money";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { asActionResult } from "@/components/gift-a-smile/use-gift-campaign";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/shared/responsive-dialog";
import { assignGiftAttention } from "@/functions/gift-a-smile";
import type { GiftAttentionRow } from "@/lib/gift-a-smile/attention";
import type { GiftWishRow } from "@/lib/gift-a-smile/schema";

function AssignBody({
  item,
  onDone,
  wishes,
}: {
  item: GiftAttentionRow;
  onDone: () => void;
  wishes: GiftWishRow[];
}) {
  const assign = useServerFn(assignGiftAttention);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const total = wishes
    .filter((wish) => picked.includes(wish.id))
    .reduce((sum, wish) => sum + wish.pricePaise, 0);
  const toggle = (id: string, on: boolean) =>
    setPicked((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)));
  const submit = useEventCallback(async () => {
    setSaving(true);
    const result = await asActionResult("giftAttention.assign", () =>
      assign({ data: { id: item.id, wishIds: picked } })
    );
    setSaving(false);
    if (result.type === "error") {
      toast.error("Couldn't assign the Wishes", {
        description: result.error?.message,
      });
      return;
    }
    toast.success("Wishes assigned");
    onDone();
  });

  return (
    <>
      {wishes.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No Wish is Available to assign.
        </p>
      ) : (
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
          {wishes.map((wish) => (
            <li key={wish.id}>
              <label className="flex min-h-11 items-center gap-3 px-3 py-1.5 text-sm">
                <Checkbox
                  checked={picked.includes(wish.id)}
                  onCheckedChange={(on) => toggle(wish.id, on === true)}
                />
                <span className="min-w-0 flex-1 truncate">
                  {wish.firstName} · {wish.item} · {wish.neighbourhood}
                </span>
                <span className="font-mono tabular-nums">
                  {formatPaise(wish.pricePaise)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm" data-testid="gift-assign-total">
        Picked {formatPaise(total)} of {formatPaise(item.amountPaise)} paid
      </p>
      <DialogFooter>
        <Button
          disabled={saving || total !== item.amountPaise}
          onClick={submit}
          type="button"
        >
          {saving ? "Assigning..." : "Assign Wishes"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Picks Available Wishes worth exactly what a payment brought. */
export function AssignWishesDialog({
  item,
  onDone,
  onOpenChange,
  wishes,
}: {
  item: GiftAttentionRow | null;
  onDone: () => void;
  onOpenChange: (open: boolean) => void;
  wishes: GiftWishRow[];
}) {
  return (
    <Dialog onOpenChange={onOpenChange} open={item !== null}>
      <DialogContent className="sm:max-w-(--dialog-sm)">
        <DialogHeader>
          <DialogTitle>Assign Wishes</DialogTitle>
          <DialogDescription>
            The donor paid for Wishes they could not be given. Pick Available
            Wishes that add up to exactly what was paid.
          </DialogDescription>
        </DialogHeader>
        {item ? (
          <AssignBody
            item={item}
            key={item.id}
            onDone={() => {
              onDone();
              onOpenChange(false);
            }}
            wishes={wishes}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
