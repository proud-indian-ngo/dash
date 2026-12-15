import {
  Cancel01Icon,
  Edit02Icon,
  MoneySend01Icon,
} from "@hugeicons/core-free-icons";
import { DataGridColumnHeader } from "@pi-dash/design-system/components/reui/data-grid/data-grid-column-header";
import type { DataGridColumnDef } from "@pi-dash/design-system/components/reui/data-grid/data-grid-features";
import type { FilterField } from "@pi-dash/design-system/components/reui/filters/filters-types";
import { Skeleton } from "@pi-dash/design-system/components/ui/skeleton";
import {
  WISH_STATE_LABELS,
  type WishState,
  wishStateValues,
} from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";

import { COLUMN_ICONS } from "@/components/data-table/column-icons";
import { DataTableWrapper } from "@/components/data-table/data-table-wrapper";
import { selectField } from "@/components/data-table/filter-fields";
import { ResponsiveActionMenu } from "@/components/shared/responsive-action-menu";
import { RowActionsButton } from "@/components/shared/row-actions-button";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import type { GiftWishRow } from "@/lib/gift-a-smile/schema";

const WITHDRAWN = "withdrawn";

const STATE_TONE: Record<WishState, StatusTone> = {
  available: "info",
  bought: "success",
  covered: "neutral",
  funded: "success",
  handed_over: "success",
  held: "warning",
};

/** A withdrawn Wish reads as its own state in the table and its filter. */
const rowState = (row: GiftWishRow) => (row.withdrawn ? WITHDRAWN : row.state);

function getWishFilterValue(row: GiftWishRow, path: string[]): unknown {
  switch (path[0]) {
    case "state": {
      return rowState(row);
    }
    case "item": {
      return row.item;
    }
    case "neighbourhood": {
      return row.neighbourhood;
    }
    default: {
      return;
    }
  }
}

const distinct = (values: string[]) =>
  [...new Set(values)]
    .sort((a, b) => a.localeCompare(b))
    .map((value) => ({ label: value, value }));

function wishFilterFields(rows: GiftWishRow[]): FilterField[] {
  return [
    selectField("state", "State", [
      ...wishStateValues.map((value) => ({
        label: WISH_STATE_LABELS[value],
        value,
      })),
      { label: "Withdrawn", value: WITHDRAWN },
    ]),
    selectField("item", "Item", distinct(rows.map((row) => row.item))),
    selectField(
      "neighbourhood",
      "Neighbourhood",
      distinct(rows.map((row) => row.neighbourhood))
    ),
  ];
}

function searchWish(row: GiftWishRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) {
    return true;
  }
  return [row.fullName, row.centre, row.neighbourhood, row.item, row.publicId]
    .join(" ")
    .toLowerCase()
    .includes(q);
}

const text = (className: string) => <Skeleton className={className} />;

export function WishesTable({
  data,
  isLoading,
  onCorrect,
  onRefund,
  onWithdraw,
}: {
  data: GiftWishRow[];
  isLoading?: boolean;
  onCorrect: (wish: GiftWishRow) => void;
  /** Present for finance only: refunds the donor of a paid Wish. */
  onRefund?: (wish: GiftWishRow) => void;
  onWithdraw: (wish: GiftWishRow) => void;
}) {
  const columns: DataGridColumnDef<GiftWishRow>[] = [
    {
      accessorFn: (row) => row.fullName,
      cell: ({ row }) => (
        <span className="truncate text-sm font-medium">
          {row.original.fullName}
        </span>
      ),
      header: ({ column }) => (
        <DataGridColumnHeader column={column} title="Child" visibility={true} />
      ),
      id: "fullName",
      meta: {
        compact: "primary",
        headerTitle: "Child",
        kind: "person",
        skeleton: text("h-5 w-40"),
      },
      size: 200,
    },
    {
      accessorFn: (row) => row.age,
      cell: ({ row }) => row.original.age,
      header: ({ column }) => (
        <DataGridColumnHeader column={column} title="Age" visibility={true} />
      ),
      id: "age",
      meta: { headerTitle: "Age", kind: "count", skeleton: text("h-5 w-8") },
      size: 80,
    },
    {
      accessorFn: (row) => row.item,
      cell: ({ row }) => <span className="truncate">{row.original.item}</span>,
      header: ({ column }) => (
        <DataGridColumnHeader column={column} title="Item" visibility={true} />
      ),
      id: "item",
      meta: {
        compact: "primary",
        headerTitle: "Item",
        icon: COLUMN_ICONS.item,
        kind: "text",
        skeleton: text("h-5 w-32"),
      },
      size: 180,
    },
    {
      accessorFn: (row) => row.pricePaise,
      cell: ({ row }) => formatPaise(row.original.pricePaise),
      header: ({ column }) => (
        <DataGridColumnHeader column={column} title="Price" visibility={true} />
      ),
      id: "price",
      meta: {
        compact: "trailing",
        headerTitle: "Price",
        kind: "amount",
        skeleton: text("h-5 w-16"),
      },
      size: 120,
    },
    {
      accessorFn: (row) => rowState(row),
      cell: ({ row }) =>
        row.original.withdrawn ? (
          <StatusBadge tone="danger">Withdrawn</StatusBadge>
        ) : (
          <StatusBadge tone={STATE_TONE[row.original.state]}>
            {WISH_STATE_LABELS[row.original.state]}
          </StatusBadge>
        ),
      header: ({ column }) => (
        <DataGridColumnHeader column={column} title="State" visibility={true} />
      ),
      id: "state",
      meta: {
        compact: "primary",
        headerTitle: "State",
        kind: "status",
        skeleton: text("h-5 w-20"),
      },
      size: 130,
    },
    {
      accessorFn: (row) => row.neighbourhood,
      cell: ({ row }) => (
        <span className="truncate">{row.original.neighbourhood}</span>
      ),
      header: ({ column }) => (
        <DataGridColumnHeader
          column={column}
          title="Neighbourhood"
          visibility={true}
        />
      ),
      id: "neighbourhood",
      meta: {
        headerTitle: "Neighbourhood",
        kind: "location",
        skeleton: text("h-5 w-32"),
      },
      size: 200,
    },
    {
      accessorFn: (row) => row.centre,
      cell: ({ row }) => (
        <span className="truncate">{row.original.centre}</span>
      ),
      header: ({ column }) => (
        <DataGridColumnHeader
          column={column}
          title="Centre"
          visibility={true}
        />
      ),
      id: "centre",
      meta: {
        headerTitle: "Centre",
        icon: COLUMN_ICONS.center,
        kind: "text",
        skeleton: text("h-5 w-32"),
      },
      size: 180,
    },
    {
      accessorFn: (row) => row.gender,
      cell: ({ row }) => row.original.gender,
      header: ({ column }) => (
        <DataGridColumnHeader
          column={column}
          title="Gender"
          visibility={true}
        />
      ),
      id: "gender",
      meta: {
        headerTitle: "Gender",
        icon: COLUMN_ICONS.gender,
        kind: "text",
        skeleton: text("h-5 w-12"),
      },
      size: 100,
    },
    {
      accessorFn: (row) => row.className,
      cell: ({ row }) => row.original.className,
      header: ({ column }) => (
        <DataGridColumnHeader column={column} title="Class" visibility={true} />
      ),
      id: "className",
      meta: { headerTitle: "Class", kind: "text", skeleton: text("h-5 w-10") },
      size: 90,
    },
    {
      accessorFn: (row) => row.publicId,
      cell: ({ row }) => row.original.publicId,
      header: ({ column }) => (
        <DataGridColumnHeader
          column={column}
          title="Public ID"
          visibility={true}
        />
      ),
      id: "publicId",
      meta: {
        headerTitle: "Public ID",
        kind: "id",
        skeleton: text("h-5 w-20"),
      },
      size: 120,
    },
    {
      cell: ({ row }) =>
        row.original.withdrawn ? null : (
          <ResponsiveActionMenu
            actions={[
              {
                icon: Edit02Icon,
                id: "correct",
                label: "Correct",
                onSelect: () => onCorrect(row.original),
              },
              row.original.state === "available" && {
                destructive: true,
                group: "destructive",
                icon: Cancel01Icon,
                id: "withdraw",
                label: "Withdraw",
                onSelect: () => onWithdraw(row.original),
              },
              onRefund !== undefined &&
                row.original.paidByDonor && {
                  destructive: true,
                  group: "destructive",
                  icon: MoneySend01Icon,
                  id: "refund",
                  label: "Refund",
                  onSelect: () => onRefund(row.original),
                },
            ]}
            title={`${row.original.fullName} actions`}
            trigger={<RowActionsButton />}
          />
        ),
      enableHiding: false,
      enableResizing: false,
      enableSorting: false,
      header: "",
      id: "actions",
      meta: {
        cellClassName: "text-center",
        enableColumnOrdering: false,
        headerTitle: "",
        skeleton: <Skeleton className="size-7" />,
        stopRowClick: true,
      },
      minSize: 52,
      size: 52,
    },
  ];

  return (
    <DataTableWrapper
      columns={columns}
      compactOnMobile
      data={data}
      emptyMessage="No Wishes yet."
      filter={{
        fields: wishFilterFields(data),
        getValue: getWishFilterValue,
        viewField: "state",
      }}
      getRowId={(row) => row.id}
      isLoading={isLoading}
      searchFn={searchWish}
      searchPlaceholder="Search Wishes..."
      storageKey="gift_wishes_table_state_v1"
      tableLayout={{
        columnsDraggable: true,
        columnsPinnable: true,
        columnsResizable: true,
        columnsVisibility: true,
      }}
    />
  );
}
