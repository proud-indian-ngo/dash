import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { env } from "@pi-dash/env/web";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { DataRightsTable } from "@/components/data-rights/data-rights-table";
import { LogRequestDialog } from "@/components/data-rights/log-request-dialog";
import { RequestDetailSheet } from "@/components/data-rights/request-detail-sheet";
import { PageHeader } from "@/components/shared/page-header";
import { listDataRightsRequestsFn } from "@/functions/data-rights";
import { assertPermission } from "@/lib/route-guards";

export const Route = createFileRoute("/_app/data-requests")({
  beforeLoad: ({ context }) => assertPermission(context, "privacy.requests"),
  component: DataRequestsRoute,
  head: () => ({
    meta: [{ title: `Data requests | ${env.VITE_APP_NAME}` }],
  }),
  loader: () => listDataRightsRequestsFn(),
});

function DataRequestsRoute() {
  const requests = Route.useLoaderData();
  const router = useRouter();
  const [logOpen, setLogOpen] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = requests.find((r) => r.id === viewingId) ?? null;

  return (
    <div className="app-container mx-auto max-w-7xl px-2 py-6 sm:px-4">
      <PageHeader
        actions={
          <Button onClick={() => setLogOpen(true)} type="button">
            <HugeiconsIcon
              className="size-4"
              icon={PlusSignIcon}
              strokeWidth={2}
            />
            Log a request
          </Button>
        }
        description="Requests people make about their data: to see it, correct it, delete it, name a nominee or complain. Downloads and deletions done in the dashboard log themselves. We aim to answer within 30 days; the law allows 90."
        title="Data requests"
      />
      <div className="mt-6">
        <DataRightsTable
          data={requests}
          onView={(row) => setViewingId(row.id)}
        />
      </div>
      <LogRequestDialog
        onLogged={() => router.invalidate()}
        onOpenChange={setLogOpen}
        open={logOpen}
      />
      <RequestDetailSheet
        onAnswered={() => router.invalidate()}
        onOpenChange={(open) => {
          if (!open) {
            setViewingId(null);
          }
        }}
        request={viewing}
      />
    </div>
  );
}
