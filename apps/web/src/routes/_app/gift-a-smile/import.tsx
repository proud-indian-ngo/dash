import { Button } from "@pi-dash/design-system/components/ui/button";
import { Spinner } from "@pi-dash/design-system/components/ui/spinner";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import {
  WISH_IMPORT_HEADERS,
  type WishImportReview,
  isImportableWishRow,
  wishImportIssueLabel,
} from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";

import { GiftNav } from "@/components/gift-a-smile/gift-nav";
import {
  asActionResult,
  useGiftCampaign,
} from "@/components/gift-a-smile/use-gift-campaign";
import { FileDrop } from "@/components/income/import/upload-step";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { SectionListSkeleton } from "@/components/shared/page-skeleton";
import { RecordSection } from "@/components/shared/record-detail";
import { StatsCards } from "@/components/stats/stats-cards";
import {
  confirmGiftWishImport,
  previewGiftWishImport,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { MAX_IMPORT_FILE_BYTES } from "@/lib/income-import/fields";

export const Route = createFileRoute("/_app/gift-a-smile/import")({
  component: GiftImportRoute,
  head: () => ({
    meta: [{ title: `Import Wishes | ${env.VITE_APP_NAME}` }],
  }),
});

interface Preview {
  csv: string;
  review: WishImportReview;
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground rounded-lg border px-4 py-6 text-sm">
      {children}
    </p>
  );
}

function CountList({
  rows,
}: {
  rows: { count: number; detail?: string; name: string }[];
}) {
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map((row) => (
        <li
          className="flex min-h-11 items-center gap-3 px-4 py-1.5 text-sm"
          key={row.name}
        >
          <span className="min-w-0 flex-1 truncate font-medium">
            {row.name}
          </span>
          {row.detail ? (
            <span className="text-muted-foreground font-mono tabular-nums">
              {row.detail}
            </span>
          ) : null}
          <span className="font-mono tabular-nums">{row.count}</span>
        </li>
      ))}
    </ul>
  );
}

function PreviewBody({ review }: { review: WishImportReview }) {
  if (review.missingColumns.length > 0) {
    return (
      <div
        className="border-destructive/40 bg-destructive/5 rounded-md border p-4 text-sm"
        role="alert"
      >
        <p className="font-medium">The sheet is missing columns</p>
        <p className="text-muted-foreground mt-1">
          Add {review.missingColumns.join(", ")} and upload it again.
        </p>
      </div>
    );
  }
  const flagged = review.rows.filter((row) => row.issues.length > 0);
  const skipped = review.rows.length - review.importable;
  return (
    <div className="flex flex-col gap-6">
      <StatsCards
        items={[
          { label: "Rows", value: review.rows.length },
          { label: "Will import", tone: "success", value: review.importable },
          {
            label: "Will be skipped",
            tone: skipped > 0 ? "danger" : "neutral",
            value: skipped,
          },
          {
            label: "Flagged",
            tone: review.flagged > 0 ? "warning" : "neutral",
            value: review.flagged,
          },
        ]}
      />
      {flagged.length > 0 ? (
        <RecordSection title="Flagged rows">
          <ul className="divide-y rounded-lg border">
            {flagged.map((row) => (
              <li
                className="grid gap-x-4 gap-y-0.5 px-4 py-2 text-sm sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,2fr)]"
                key={row.line}
              >
                <span className="text-muted-foreground font-mono tabular-nums">
                  Row {row.line}
                </span>
                <span className="truncate font-medium">
                  {row.fullName || "No name"}
                </span>
                <span>
                  {row.issues.map(wishImportIssueLabel).join("; ")}
                  <span className="text-muted-foreground">
                    {isImportableWishRow(row)
                      ? " (still imports)"
                      : " (skipped)"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </RecordSection>
      ) : null}
      <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
        <RecordSection title="Items">
          {review.items.length === 0 ? (
            <Note>No row will import.</Note>
          ) : (
            <CountList
              rows={review.items.map((item) => ({
                count: item.count,
                detail: formatPaise(item.pricePaise),
                name: item.name,
              }))}
            />
          )}
        </RecordSection>
        <RecordSection title="Neighbourhoods">
          {review.neighbourhoods.length === 0 ? (
            <Note>No row will import.</Note>
          ) : (
            <CountList rows={review.neighbourhoods} />
          )}
        </RecordSection>
        {review.companies.length > 0 ? (
          <RecordSection title="Bought by companies">
            <CountList rows={review.companies} />
          </RecordSection>
        ) : null}
      </div>
    </div>
  );
}

function GiftImportRoute() {
  const { state } = useGiftCampaign();
  const campaign = state.kind === "ready" ? state.campaign : null;
  const navigate = useNavigate();
  const preview = useServerFn(previewGiftWishImport);
  const confirmImport = useServerFn(confirmGiftWishImport);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Preview | null>(null);

  const handleFile = useEventCallback(async (chosen: File) => {
    if (!campaign) {
      return;
    }
    setFile(chosen);
    setResult(null);
    setFileError(null);
    if (chosen.size > MAX_IMPORT_FILE_BYTES) {
      setFileError("The file is larger than 5 MB.");
      return;
    }
    setChecking(true);
    await chosen
      .text()
      .then(async (csv) => {
        const review = await preview({
          data: { campaignId: campaign.id, csv },
        });
        setResult({ csv, review });
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error
            ? error.message
            : "The file could not be read.";
        log.error({
          action: "giftWishImport.preview",
          caughtError: message,
          component: "GiftImportRoute",
        });
        setFileError(message);
      });
    setChecking(false);
  });

  const importAction = useConfirmAction<Preview>({
    onConfirm: (payload) =>
      asActionResult("giftWishImport.confirm", () =>
        confirmImport({
          data: {
            campaignId: campaign?.id ?? "",
            csv: payload.csv,
            expectedImportable: payload.review.importable,
          },
        })
      ),
    onError: (message) =>
      toast.error("Couldn't import the Wishes", { description: message }),
    onSuccess: () => {
      toast.success("Wishes imported");
      void navigate({ to: "/gift-a-smile/wishes" });
    },
  });
  const handleConfirmOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      importAction.cancel();
    }
  });
  const importable = result?.review.importable ?? 0;
  const skipped = result ? result.review.rows.length - importable : 0;

  let body: React.ReactNode;
  if (state.kind === "loading") {
    body = <SectionListSkeleton />;
  } else if (state.kind === "error") {
    body = (
      <Note>Couldn't load the Campaign. Reload the page to try again.</Note>
    );
  } else if (!campaign) {
    body = <Note>Create the Campaign first, then import its Wishes.</Note>;
  } else if (campaign.status !== "draft") {
    body = (
      <Note>
        The sheet is imported before the wishlist opens. Now that it is open,
        add, correct or withdraw one Wish at a time on the Wishes page.
      </Note>
    );
  } else if (campaign.items.length === 0) {
    body = (
      <Note>
        Add the Campaign's Items first. Each row's Item is checked against that
        list and takes its price from it.
      </Note>
    );
  } else {
    body = (
      <div className="flex max-w-5xl flex-col gap-6">
        <div className="bg-muted/40 rounded-lg p-4 text-sm">
          <p className="font-medium">What the file needs</p>
          <p className="text-muted-foreground mt-1">
            The Google Sheet saved as CSV, one row per child, with a header row
            holding these columns: {WISH_IMPORT_HEADERS.join(", ")}. First name
            may be left blank; it is then taken from the child's name. Class may
            be left blank or left out. Company names a company that buys the
            gift itself; add the company under Companies first. Nothing is saved
            until you confirm the preview below.
          </p>
        </div>
        <FileDrop error={fileError} file={file} onFile={handleFile} />
        {checking ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner className="size-4" />
            Checking the sheet...
          </p>
        ) : null}
        {result ? <PreviewBody review={result.review} /> : null}
        {result && importable > 0 ? (
          <div className="flex justify-end">
            <Button onClick={() => importAction.trigger(result)} type="button">
              Import {importable} {importable === 1 ? "Wish" : "Wishes"}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
      <PageHeader
        description="Bring the children's Wishes in from the sheet before the wishlist opens. The preview flags rows to fix; nothing is saved until you confirm."
        title="Import Wishes"
      />
      <GiftNav />
      <div className="mt-4">{body}</div>
      <ConfirmDialog
        confirmLabel={`Import ${importable} ${importable === 1 ? "Wish" : "Wishes"}`}
        description={
          skipped > 0
            ? `${importable} rows become Wishes. ${skipped} flagged rows are skipped: fix them in the sheet and upload it again, or add those Wishes one at a time.`
            : `${importable} rows become Wishes.`
        }
        loading={importAction.isLoading}
        loadingLabel="Importing..."
        onConfirm={importAction.confirm}
        onOpenChange={handleConfirmOpenChange}
        open={importAction.isOpen}
        title="Import the Wishes?"
        variant="default"
      />
    </div>
  );
}
