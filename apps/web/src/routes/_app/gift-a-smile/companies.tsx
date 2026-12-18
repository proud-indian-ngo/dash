import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { env } from "@pi-dash/env/web";
import { GIFT_FINANCE_PERMISSION } from "@pi-dash/shared/gift-a-smile";
import { formatPaise } from "@pi-dash/shared/money";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

import {
  type GiftField,
  GiftFieldsDialog,
} from "@/components/gift-a-smile/gift-fields-dialog";
import { GiftListPage } from "@/components/gift-a-smile/gift-list-page";
import { GiftTextDialog } from "@/components/gift-a-smile/gift-text-dialog";
import { ImageUploadDialog } from "@/components/gift-a-smile/image-upload-dialog";
import {
  asActionResult,
  useGiftCampaign,
} from "@/components/gift-a-smile/use-gift-campaign";
import { useGiftList } from "@/components/gift-a-smile/use-gift-list";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { useApp } from "@/context/app-context";
import {
  cancelGiftBlock,
  createGiftBlock,
  createGiftInKindBlock,
  linkGiftBlockFundraiser,
  setGiftBlockLogo,
  listGiftBlocks,
  recordGiftBlockTransfer,
  revealGiftBlockPan,
  setGiftBlockGreeting,
} from "@/functions/gift-a-smile";
import { useConfirmAction } from "@/hooks/use-confirm-action";
import { DATE } from "@/lib/date-formats";
import type { GiftBlockRow } from "@/lib/gift-a-smile/blocks";

export const Route = createFileRoute("/_app/gift-a-smile/companies")({
  component: GiftCompaniesRoute,
  head: () => ({
    meta: [{ title: `Companies | ${env.VITE_APP_NAME}` }],
  }),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date");
const required = (label: string) =>
  z.string().trim().min(1, `${label} is required`);

const BLOCK_FIELDS: GiftField[] = [
  { label: "Company", name: "companyName", required: true },
  {
    description: "How many Available Wishes the company takes.",
    label: "Wishes",
    name: "wishCount",
    required: true,
  },
  {
    description: "Leave empty for Wishes from any Neighbourhood.",
    label: "Neighbourhood",
    name: "neighbourhood",
  },
  {
    label: "Commitment date",
    name: "commitmentDate",
    required: true,
    type: "date",
  },
  {
    description: "The email or letter in which the company committed.",
    label: "Commitment reference",
    name: "commitmentReference",
    required: true,
  },
];
const blockSchema = z.object({
  commitmentDate: day,
  commitmentReference: required("Commitment reference").max(200),
  companyName: required("Company").max(160),
  neighbourhood: z.string().trim().max(120),
  wishCount: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, "Enter a number of Wishes")
    .refine((value) => Number(value) >= 1 && Number(value) <= 500, "1 to 500"),
});

const IN_KIND_FIELDS: GiftField[] = [
  {
    description:
      "As the import's Company column spells it. The import gives the company the children it chose.",
    label: "Company",
    name: "companyName",
    required: true,
  },
  {
    label: "Commitment date",
    name: "commitmentDate",
    required: true,
    type: "date",
  },
  {
    description: "The email or letter in which the company committed.",
    label: "Commitment reference",
    name: "commitmentReference",
    required: true,
  },
];
const inKindSchema = blockSchema.pick({
  commitmentDate: true,
  commitmentReference: true,
  companyName: true,
});

const TRANSFER_FIELDS: GiftField[] = [
  {
    description: "The UTR or reference on the bank statement.",
    label: "Bank reference",
    name: "bankReference",
    required: true,
  },
  { label: "Received on", name: "receivedOn", required: true, type: "date" },
  {
    description: "For the 80G receipt. Seen by finance only.",
    label: "Company PAN",
    name: "pan",
  },
];
const transferSchema = z.object({
  bankReference: required("Bank reference").max(120),
  pan: z
    .string()
    .trim()
    .regex(/^$|^[A-Za-z]{5}\d{4}[A-Za-z]$/, "Enter a valid PAN"),
  receivedOn: day,
});

const FUNDRAISER_FIELDS: GiftField[] = [
  {
    description:
      "The last part of the Fundraiser's link. Leave empty to unlink.",
    label: "Fundraiser link name",
    name: "fundraiserSlug",
  },
];
const fundraiserSchema = z.object({
  fundraiserSlug: z.string().trim().max(80),
});

function blockStatus(row: GiftBlockRow) {
  if (row.cancelled) {
    return "Cancelled";
  }
  if (row.inKind) {
    return "Buys the gifts";
  }
  return row.receivedOn ? "Paid" : "Awaiting transfer";
}

function blockTone(row: GiftBlockRow) {
  if (row.cancelled) {
    return "neutral" as const;
  }
  return row.receivedOn || row.inKind
    ? ("success" as const)
    : ("warning" as const);
}

type Editing = {
  block: GiftBlockRow;
  kind: "fundraiser" | "greeting" | "logo" | "transfer";
};

function GiftCompaniesRoute() {
  const { reload: reloadCampaign, state } = useGiftCampaign();
  const campaign = state.kind === "ready" ? state.campaign : null;
  const { hasPermission } = useApp();
  const isFinance = hasPermission(GIFT_FINANCE_PERMISSION);
  const load = useServerFn(listGiftBlocks);
  const create = useServerFn(createGiftBlock);
  const createInKind = useServerFn(createGiftInKindBlock);
  const greet = useServerFn(setGiftBlockGreeting);
  const transfer = useServerFn(recordGiftBlockTransfer);
  const link = useServerFn(linkGiftBlockFundraiser);
  const setLogo = useServerFn(setGiftBlockLogo);
  const cancel = useServerFn(cancelGiftBlock);
  const reveal = useServerFn(revealGiftBlockPan);
  // A revealed PAN is shown until the page is left; each reveal is audited.
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const list = useGiftList<GiftBlockRow>("giftBlocks.load", state, load);
  const [adding, setAdding] = useState(false);
  const [addingInKind, setAddingInKind] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);

  const reload = useEventCallback(() => {
    list.reload();
    reloadCampaign();
  });
  const stopEditing = useEventCallback((open: boolean) => {
    if (!open) {
      setEditing(null);
    }
  });
  const startAdding = useEventCallback(() => setAdding(true));
  const startAddingInKind = useEventCallback(() => setAddingInKind(true));
  const approveGreeting = useEventCallback(async (block: GiftBlockRow) => {
    const result = await asActionResult("giftBlock.approveGreeting", () =>
      greet({ data: { approve: true, id: block.id } })
    );
    if (result.type === "error") {
      toast.error("Couldn't approve the greeting", {
        description: result.error?.message,
      });
      return;
    }
    toast.success("Greeting approved");
    list.reload();
  });
  const cancelAction = useConfirmAction<GiftBlockRow>({
    onConfirm: (row) =>
      asActionResult("giftBlock.cancel", () =>
        cancel({ data: { id: row.id } })
      ),
    onError: (message) =>
      toast.error("Couldn't cancel the Block", { description: message }),
    onSuccess: () => {
      toast.success("Block cancelled");
      reload();
    },
  });
  const handleCancelOpenChange = useEventCallback((open: boolean) => {
    if (!open) {
      cancelAction.cancel();
    }
  });
  const showPan = useEventCallback(async (row: GiftBlockRow) => {
    const found: { pan: string | null } = { pan: null };
    const result = await asActionResult("giftBlock.revealPan", async () => {
      found.pan = (await reveal({ data: { id: row.id } })).pan;
    });
    if (result.type === "error") {
      toast.error("Couldn't show the PAN", {
        description: result.error?.message,
      });
      return;
    }
    const { pan } = found;
    if (pan) {
      setRevealed((current) => ({ ...current, [row.id]: pan }));
    }
  });
  const saveBlock = useEventCallback(async (values: Record<string, string>) => {
    if (campaign) {
      await create({
        data: {
          campaignId: campaign.id,
          commitmentDate: values.commitmentDate ?? "",
          commitmentReference: values.commitmentReference ?? "",
          companyName: values.companyName ?? "",
          neighbourhood: values.neighbourhood?.trim() || null,
          wishCount: Number(values.wishCount),
        },
      });
    }
  });
  const saveInKind = useEventCallback(
    async (values: Record<string, string>) => {
      if (campaign) {
        await createInKind({
          data: {
            campaignId: campaign.id,
            commitmentDate: values.commitmentDate ?? "",
            commitmentReference: values.commitmentReference ?? "",
            companyName: values.companyName ?? "",
          },
        });
      }
    }
  );
  const saveGreeting = useEventCallback(async (text: string) => {
    if (editing) {
      await greet({ data: { id: editing.block.id, text } });
    }
  });
  const saveTransfer = useEventCallback(
    async (values: Record<string, string>) => {
      if (editing) {
        await transfer({
          data: {
            bankReference: values.bankReference ?? "",
            id: editing.block.id,
            pan: values.pan?.trim() || null,
            receivedOn: values.receivedOn ?? "",
          },
        });
      }
    }
  );
  const saveFundraiser = useEventCallback(
    async (values: Record<string, string>) => {
      if (editing) {
        await link({
          data: {
            fundraiserSlug: values.fundraiserSlug?.trim() || null,
            id: editing.block.id,
          },
        });
      }
    }
  );
  const saveLogo = useEventCallback((key: string) =>
    setLogo({ data: { id: editing?.block.id ?? "", key } })
  );
  const canAdd =
    campaign !== null &&
    (campaign.status === "draft" || campaign.status === "open");
  const block = editing?.block;

  return (
    <>
      <GiftListPage
        actions={
          canAdd ? (
            <>
              {campaign?.status === "draft" ? (
                <Button
                  onClick={startAddingInKind}
                  type="button"
                  variant="outline"
                >
                  Add company that buys
                </Button>
              ) : null}
              <Button onClick={startAdding} type="button">
                <HugeiconsIcon
                  className="size-4"
                  icon={PlusSignIcon}
                  strokeWidth={2}
                />
                Add company
              </Button>
            </>
          ) : null
        }
        description="Companies that pay for a Block of Wishes by bank transfer, or buy the gifts and have them delivered to us. A transfer Block's Wishes are held from the written commitment and Funded once finance records the transfer; an unpaid one is Covered when the wishlist closes. A company that buys gets the children it chose through the import's Company column, Funded at once."
        empty="No company has taken a Block yet."
        failed={list.failed}
        isEmpty={list.rows.length === 0}
        isLoading={list.isLoading}
        onRetry={reload}
        title="Companies"
      >
        <ul className="grid gap-3">
          {list.rows.map((row) => (
            <li
              className="rounded-lg border p-4"
              data-testid="gift-block"
              key={row.id}
            >
              <div className="flex flex-wrap items-center gap-2">
                {row.logoUrl ? (
                  <img
                    alt={`${row.companyName} logo`}
                    className="size-8 rounded object-contain"
                    height={32}
                    src={row.logoUrl}
                    width={32}
                  />
                ) : null}
                <p className="font-medium">{row.companyName}</p>
                <StatusBadge tone={blockTone(row)}>
                  {blockStatus(row)}
                </StatusBadge>
                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                  {row.wishes} {row.wishes === 1 ? "Wish" : "Wishes"} ·{" "}
                  {formatPaise(row.amountPaise)}
                </span>
              </div>
              <p className="text-muted-foreground mt-2 text-sm">
                Committed{" "}
                {format(new Date(`${row.commitmentDate}T00:00:00`), DATE)} ·{" "}
                {row.commitmentReference}
                {row.receivedOn
                  ? ` · received ${format(new Date(`${row.receivedOn}T00:00:00`), DATE)}, ${row.bankReference ?? ""}`
                  : ""}
                {row.fundraiserSlug
                  ? ` · Fundraiser ${row.fundraiserSlug}`
                  : ""}
              </p>
              {row.panLast4 ? (
                <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-2 font-mono text-sm">
                  PAN {revealed[row.id] ?? `••••••${row.panLast4}`}
                  {revealed[row.id] ? null : (
                    <Button
                      onClick={() => showPan(row)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Show PAN
                    </Button>
                  )}
                </p>
              ) : null}
              {row.greetingText ? (
                <p className="mt-2 text-sm">
                  <span className="whitespace-pre-wrap">
                    {row.greetingText}
                  </span>{" "}
                  <StatusBadge
                    tone={row.greetingApproved ? "success" : "warning"}
                  >
                    {row.greetingApproved
                      ? "Greeting approved"
                      : "Greeting not approved"}
                  </StatusBadge>
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2" hidden={row.cancelled}>
                {isFinance &&
                !row.inKind &&
                !row.receivedOn &&
                row.wishes > 0 ? (
                  <Button
                    onClick={() => setEditing({ block: row, kind: "transfer" })}
                    size="sm"
                    type="button"
                  >
                    Record transfer
                  </Button>
                ) : null}
                <Button
                  onClick={() => setEditing({ block: row, kind: "greeting" })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Greeting
                </Button>
                {row.greetingText && !row.greetingApproved ? (
                  <Button
                    onClick={() => approveGreeting(row)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Approve greeting
                  </Button>
                ) : null}
                <Button
                  onClick={() => setEditing({ block: row, kind: "fundraiser" })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Fundraiser
                </Button>
                <Button
                  onClick={() => setEditing({ block: row, kind: "logo" })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Logo
                </Button>
                <Button
                  nativeButton={false}
                  render={
                    // biome-ignore lint/a11y/useAnchorContent: Button supplies the content
                    <a
                      download
                      href={`/api/gift-block-export?blockId=${row.id}`}
                    />
                  }
                  size="sm"
                  variant="outline"
                >
                  Export
                </Button>
                {row.receivedOn ? null : (
                  <Button
                    onClick={() => cancelAction.trigger(row)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Cancel Block
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </GiftListPage>
      <ConfirmDialog
        confirmLabel="Cancel Block"
        description={`${cancelAction.payload?.companyName ?? "The company"} gives up its Wishes. While the wishlist is open they go back on the list for donors; after it closes they are Covered.${cancelAction.payload?.inKind ? " Not once any of its gifts has arrived." : ""}`}
        loading={cancelAction.isLoading}
        loadingLabel="Cancelling..."
        onConfirm={cancelAction.confirm}
        onOpenChange={handleCancelOpenChange}
        open={cancelAction.isOpen}
        title="Cancel this Block?"
      />
      <GiftFieldsDialog
        description="Records the company's written commitment and holds that many Available Wishes for it."
        errorTitle="Couldn't add the company"
        fields={BLOCK_FIELDS}
        initial={{
          commitmentDate: "",
          commitmentReference: "",
          companyName: "",
          neighbourhood: "",
          wishCount: "",
        }}
        onOpenChange={setAdding}
        onSaved={reload}
        open={adding}
        save={saveBlock}
        schema={blockSchema}
        submitLabel="Assign Block"
        successMessage="Block assigned"
        title="Add company"
      />
      <GiftFieldsDialog
        description="Records a company that buys the gifts itself and has them delivered to us. It has no Wishes until the import names it in the Company column."
        errorTitle="Couldn't add the company"
        fields={IN_KIND_FIELDS}
        initial={{
          commitmentDate: "",
          commitmentReference: "",
          companyName: "",
        }}
        onOpenChange={setAddingInKind}
        onSaved={reload}
        open={addingInKind}
        save={saveInKind}
        schema={inKindSchema}
        submitLabel="Add company"
        successMessage="Company added"
        title="Add company that buys"
      />
      <GiftTextDialog
        description="What the company's Cards say, in place of a donor's Message. It prints once approved. Leave it empty for the standard greeting."
        errorTitle="Couldn't save the greeting"
        initial={block?.greetingText ?? ""}
        label="Greeting"
        maxLength={200}
        onOpenChange={stopEditing}
        onSaved={list.reload}
        open={editing?.kind === "greeting"}
        required={false}
        save={saveGreeting}
        submitLabel="Save greeting"
        successMessage="Greeting saved"
        title={`Greeting from ${block?.companyName ?? "the company"}`}
      />
      <GiftFieldsDialog
        description={`${formatPaise(block?.amountPaise ?? 0)} from ${block?.companyName ?? "the company"} has reached the bank. Its Wishes become Funded. Record the donation and its receipt under Income as for any bank transfer.`}
        errorTitle="Couldn't record the transfer"
        fields={TRANSFER_FIELDS}
        initial={{ bankReference: "", pan: "", receivedOn: "" }}
        onOpenChange={stopEditing}
        onSaved={reload}
        open={editing?.kind === "transfer"}
        save={saveTransfer}
        schema={transferSchema}
        submitLabel="Record transfer"
        successMessage="Transfer recorded"
        title="Record bank transfer"
      />
      <GiftFieldsDialog
        description="A company's Fundraiser shows the company's name and logo and counts its Block once paid."
        errorTitle="Couldn't link the Fundraiser"
        fields={FUNDRAISER_FIELDS}
        initial={{
          fundraiserSlug: block?.fundraiserSlug ?? "",
        }}
        onOpenChange={stopEditing}
        onSaved={list.reload}
        open={editing?.kind === "fundraiser"}
        save={saveFundraiser}
        schema={fundraiserSchema}
        submitLabel="Save"
        successMessage="Fundraiser saved"
        title="Company Fundraiser"
      />
      <ImageUploadDialog
        description="The company's Fundraiser shows it. The dashboard serves it to the website; a new upload replaces the old one."
        onOpenChange={stopEditing}
        onSaved={list.reload}
        open={editing?.kind === "logo"}
        save={saveLogo}
        submitLabel="Upload logo"
        title={`Logo of ${block?.companyName ?? "the company"}`}
      />
    </>
  );
}
