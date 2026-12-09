import { Button } from "@pi-dash/design-system/components/ui/button";
import type { ReactNode } from "react";

import { GiftNav } from "@/components/gift-a-smile/gift-nav";
import { PageHeader } from "@/components/shared/page-header";
import { SectionListSkeleton } from "@/components/shared/page-skeleton";

/** The frame of a Gift a Smile list screen: header, sections, then one of four states. */
export function GiftListPage({
  actions,
  children,
  description,
  empty,
  failed,
  isEmpty,
  isLoading,
  onRetry,
  title,
}: {
  actions?: ReactNode;
  children: ReactNode;
  description: string;
  empty: string;
  failed: boolean;
  isEmpty: boolean;
  isLoading: boolean;
  onRetry: () => void;
  title: string;
}) {
  let body: ReactNode = children;
  if (failed) {
    body = (
      <div
        className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-3 rounded-md border p-4"
        role="alert"
      >
        <p className="font-medium">Couldn't load this list</p>
        <Button onClick={onRetry} size="sm" type="button" variant="outline">
          Retry
        </Button>
      </div>
    );
  } else if (isLoading) {
    body = <SectionListSkeleton />;
  } else if (isEmpty) {
    body = (
      <p className="text-muted-foreground rounded-lg border px-4 py-6 text-sm">
        {empty}
      </p>
    );
  }
  return (
    <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
      <PageHeader actions={actions} description={description} title={title} />
      <GiftNav />
      <div className="mt-4">{body}</div>
    </div>
  );
}
