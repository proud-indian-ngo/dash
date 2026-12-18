import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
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
import { StatusBadge } from "@/components/shared/status-badge";
import {
  getGiftBuyingList,
  markGiftGroupBought,
  setGiftSubstituteNote,
  untickGiftWishBought,
} from "@/functions/gift-a-smile";
import type { GiftBuyingGroup } from "@/lib/gift-a-smile/fulfilment";

export const Route = createFileRoute("/_app/gift-a-smile/buying")({
  component: GiftBuyingRoute,
  head: () => ({
    meta: [{ title: `Buying list | ${env.VITE_APP_NAME}` }],
  }),
});

type BuyingWish = GiftBuyingGroup["wishes"][number];

function GiftBuyingRoute() {
  const { state } = useGiftCampaign();
  const campaignId = state.kind === "ready" ? state.campaign?.id : undefined;
  const load = useServerFn(getGiftBuyingList);
  const markBought = useServerFn(markGiftGroupBought);
  const untick = useServerFn(untickGiftWishBought);
  const saveNote = useServerFn(setGiftSubstituteNote);
  const list = useGiftList<GiftBuyingGroup>("giftBuying.load", state, load);
  const [busy, setBusy] = useState<string | null>(null);
  const [noting, setNoting] = useState<BuyingWish | null>(null);

  const run = useEventCallback(
    async (
      key: string,
      action: string,
      work: () => Promise<unknown>,
      done: string
    ) => {
      setBusy(key);
      const result = await asActionResult(action, work);
      setBusy(null);
      if (result.type === "error") {
        toast.error("Couldn't update the buying list", {
          description: result.error?.message,
        });
        return;
      }
      toast.success(done);
      list.reload();
    }
  );
  const handleNoteOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      setNoting(null);
    }
  });
  const submitNote = useEventCallback(async (text: string) => {
    if (noting) {
      await saveNote({ data: { note: text || null, wishId: noting.id } });
    }
  });

  return (
    <GiftListPage
      description="Every gift to buy, by Item and Neighbourhood, whether a donor paid for it or it is Covered. Tick a whole line once it is bought. A company that buys its gifts has its own lines: tick them when its delivery arrives."
      empty="Nothing to buy yet. Gifts appear here once they are Funded or Covered."
      failed={list.failed}
      isEmpty={list.rows.length === 0}
      isLoading={list.isLoading}
      onRetry={list.reload}
      title="Buying list"
    >
      <ul className="grid gap-3">
        {list.rows.map((group) => {
          const key = `${group.item}|${group.neighbourhood}|${group.inKind?.blockId ?? ""}`;
          return (
            <li
              className="rounded-lg border"
              data-testid="gift-buying-group"
              key={key}
            >
              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{group.item}</p>
                  <p className="text-muted-foreground text-sm">
                    {group.neighbourhood} ·{" "}
                    {group.inKind
                      ? `Bought by ${group.inKind.companyName} · ${group.toBuy} to arrive · ${group.bought} arrived`
                      : `${group.toBuy} to buy · ${group.bought} bought`}
                  </p>
                </div>
                {group.toBuy > 0 && campaignId ? (
                  <Button
                    disabled={busy === key}
                    onClick={() =>
                      run(
                        key,
                        "giftBuying.markBought",
                        () =>
                          markBought({
                            data: {
                              campaignId,
                              inKindBlockId: group.inKind?.blockId ?? null,
                              item: group.item,
                              neighbourhood: group.neighbourhood,
                            },
                          }),
                        `${group.toBuy} marked Bought`
                      )
                    }
                    size="sm"
                    type="button"
                  >
                    {group.inKind
                      ? `Mark ${group.toBuy} arrived`
                      : `Mark ${group.toBuy} bought`}
                  </Button>
                ) : null}
              </div>
              <details className="border-t">
                <summary className="text-muted-foreground cursor-pointer px-4 py-2 text-sm">
                  Children ({group.wishes.length})
                </summary>
                <ul className="divide-y border-t">
                  {group.wishes.map((wish) => (
                    <li
                      className="flex min-h-11 flex-wrap items-center gap-2 px-4 py-1.5 text-sm"
                      key={wish.id}
                    >
                      <span className="font-medium">{wish.firstName}</span>
                      <StatusBadge
                        tone={wish.state === "bought" ? "success" : "neutral"}
                      >
                        {wish.state === "bought" ? "Bought" : "To buy"}
                      </StatusBadge>
                      {wish.paidByDonor ? null : (
                        <StatusBadge tone="info">Covered</StatusBadge>
                      )}
                      <span className="text-muted-foreground min-w-0 flex-1 truncate">
                        {wish.substituteNote
                          ? `Substitute: ${wish.substituteNote}`
                          : ""}
                      </span>
                      <Button
                        onClick={() => setNoting(wish)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Substitute note
                      </Button>
                      {wish.state === "bought" ? (
                        <Button
                          disabled={busy === wish.id}
                          onClick={() =>
                            run(
                              wish.id,
                              "giftBuying.untick",
                              () => untick({ data: { wishId: wish.id } }),
                              `${wish.firstName}'s gift is back on the list`
                            )
                          }
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          Untick
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
      <GiftTextDialog
        description="What was bought instead, when the shop did not have the Item. Leave it empty to clear the note."
        errorTitle="Couldn't save the note"
        initial={noting?.substituteNote ?? ""}
        label="Substitute"
        maxLength={200}
        onOpenChange={handleNoteOpenChange}
        onSaved={list.reload}
        open={noting !== null}
        required={false}
        save={submitNote}
        submitLabel="Save note"
        successMessage="Note saved"
        title={`Substitute for ${noting?.firstName ?? "this child"}`}
      />
    </GiftListPage>
  );
}
