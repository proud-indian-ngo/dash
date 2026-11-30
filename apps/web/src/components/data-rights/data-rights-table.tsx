import type { DataRightsRequestRow } from "@pi-dash/db/queries/data-rights";
import { DataGridColumnHeader } from "@pi-dash/design-system/components/reui/data-grid/data-grid-column-header";
import type { DataGridColumnDef } from "@pi-dash/design-system/components/reui/data-grid/data-grid-features";
import type { FilterField } from "@pi-dash/design-system/components/reui/filters/filters-types";
import { Badge } from "@pi-dash/design-system/components/ui/badge";
import { Skeleton } from "@pi-dash/design-system/components/ui/skeleton";
import {
  DATA_RIGHTS_CHANNEL_LABELS,
  DATA_RIGHTS_KIND_LABELS,
  DATA_RIGHTS_STATUS_LABELS,
  DATA_RIGHTS_TARGET_DAYS,
} from "@pi-dash/shared/data-rights";
import { addDays, format } from "date-fns";

import { COLUMN_ICONS } from "@/components/data-table/column-icons";
import { DataTableWrapper } from "@/components/data-table/data-table-wrapper";
import { dateField, selectField } from "@/components/data-table/filter-fields";
import { DATE } from "@/lib/date-formats";

/** The day we aim to have answered by. */
export function dataRightsDueDate(
  row: Pick<DataRightsRequestRow, "receivedAt">
) {
  return addDays(row.receivedAt, DATA_RIGHTS_TARGET_DAYS);
}

function options(labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => ({ label, value }));
}

const FILTER_FIELDS: FilterField[] = [
  selectField("status", "Status", options(DATA_RIGHTS_STATUS_LABELS)),
  selectField("kind", "Request", options(DATA_RIGHTS_KIND_LABELS)),
  selectField("channel", "Came by", options(DATA_RIGHTS_CHANNEL_LABELS)),
  dateField("receivedAt", "Received"),
];

function getFilterValue(row: DataRightsRequestRow, path: string[]): unknown {
  const [key] = path;
  switch (key) {
    case "status":
    case "kind":
    case "channel":
      return row[key];
    case "receivedAt":
      return row.receivedAt.getTime();
    default:
      return;
  }
}

function searchRequest(row: DataRightsRequestRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  return [row.requesterName, row.requesterContact, row.details ?? ""]
    .join(" ")
    .toLowerCase()
    .includes(q);
}

function StatusCell({ row }: { row: DataRightsRequestRow }) {
  if (row.status !== "open") {
    return (
      <Badge variant={row.status === "done" ? "outline" : "secondary"}>
        {DATA_RIGHTS_STATUS_LABELS[row.status]}
      </Badge>
    );
  }
  const due = dataRightsDueDate(row);
  const overdue = due.getTime() < Date.now();
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={overdue ? "destructive" : "default"}>Open</Badge>
      <span
        className={
          overdue ? "text-destructive text-xs" : "text-muted-foreground text-xs"
        }
      >
        {overdue ? "Overdue since" : "Due"} {format(due, DATE)}
      </span>
    </span>
  );
}

const columns: DataGridColumnDef<DataRightsRequestRow>[] = [
  {
    accessorFn: (row) => row.requesterName,
    cell: ({ row }) => (
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">
          {row.original.requesterName}
        </span>
        <span className="text-muted-foreground truncate text-xs">
          {row.original.requesterContact}
        </span>
      </span>
    ),
    header: ({ column }) => (
      <DataGridColumnHeader column={column} title="From" visibility={true} />
    ),
    id: "requester",
    meta: {
      compact: "primary",
      headerTitle: "From",
      icon: COLUMN_ICONS.people,
      kind: "text",
      skeleton: <Skeleton className="h-5 w-40" />,
    },
    size: 240,
  },
  {
    accessorFn: (row) => DATA_RIGHTS_KIND_LABELS[row.kind],
    cell: ({ row }) => (
      <span className="text-sm">
        {DATA_RIGHTS_KIND_LABELS[row.original.kind]}
      </span>
    ),
    header: ({ column }) => (
      <DataGridColumnHeader column={column} title="Request" visibility={true} />
    ),
    id: "kind",
    meta: {
      compact: "primary",
      headerTitle: "Request",
      icon: COLUMN_ICONS.kind,
      kind: "text",
      skeleton: <Skeleton className="h-5 w-28" />,
    },
    size: 180,
  },
  {
    accessorFn: (row) => row.status,
    cell: ({ row }) => <StatusCell row={row.original} />,
    header: ({ column }) => (
      <DataGridColumnHeader column={column} title="Status" visibility={true} />
    ),
    id: "status",
    meta: {
      compact: "trailing",
      headerTitle: "Status",
      icon: COLUMN_ICONS.pending,
      kind: "text",
      skeleton: <Skeleton className="h-5 w-24" />,
    },
    size: 220,
  },
  {
    accessorFn: (row) => row.receivedAt.getTime(),
    cell: ({ row }) => (
      <span className="text-sm">{format(row.original.receivedAt, DATE)}</span>
    ),
    header: ({ column }) => (
      <DataGridColumnHeader
        column={column}
        title="Received"
        visibility={true}
      />
    ),
    id: "receivedAt",
    meta: {
      compact: "primary",
      headerTitle: "Received",
      icon: COLUMN_ICONS.submittedAt,
      kind: "date",
      skeleton: <Skeleton className="h-5 w-24" />,
    },
    size: 140,
  },
  {
    accessorFn: (row) => DATA_RIGHTS_CHANNEL_LABELS[row.channel],
    cell: ({ row }) => (
      <span className="text-muted-foreground text-sm">
        {DATA_RIGHTS_CHANNEL_LABELS[row.original.channel]}
      </span>
    ),
    header: ({ column }) => (
      <DataGridColumnHeader column={column} title="Came by" visibility={true} />
    ),
    id: "channel",
    meta: {
      headerTitle: "Came by",
      icon: COLUMN_ICONS.message,
      kind: "text",
      skeleton: <Skeleton className="h-5 w-20" />,
    },
    size: 130,
  },
  {
    accessorFn: (row) => row.closedAt?.getTime() ?? null,
    cell: ({ row }) => (
      <span className="text-muted-foreground text-sm">
        {row.original.closedAt ? format(row.original.closedAt, DATE) : "—"}
      </span>
    ),
    header: ({ column }) => (
      <DataGridColumnHeader
        column={column}
        title="Answered"
        visibility={true}
      />
    ),
    id: "closedAt",
    meta: {
      headerTitle: "Answered",
      icon: COLUMN_ICONS.completedAt,
      kind: "date",
      skeleton: <Skeleton className="h-5 w-24" />,
    },
    size: 140,
  },
];

export function DataRightsTable({
  data,
  onView,
}: {
  data: DataRightsRequestRow[];
  onView: (row: DataRightsRequestRow) => void;
}) {
  return (
    <DataTableWrapper
      columns={columns}
      compactOnMobile
      data={data}
      emptyMessage="No requests yet."
      filter={{
        fields: FILTER_FIELDS,
        getValue: getFilterValue,
        viewField: "status",
      }}
      getRowId={(row) => row.id}
      onRowClick={onView}
      searchFn={searchRequest}
      searchPlaceholder="Search by name or contact..."
      storageKey="data_rights_requests_table_state_v1"
      tableLayout={{
        columnsDraggable: true,
        columnsPinnable: true,
        columnsResizable: true,
        columnsVisibility: true,
      }}
    />
  );
}
