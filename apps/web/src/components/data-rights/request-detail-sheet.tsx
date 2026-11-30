import type { DataRightsRequestRow } from "@pi-dash/db/queries/data-rights";
import { Badge } from "@pi-dash/design-system/components/ui/badge";
import { DATA_PROTECTION_CONTACT } from "@pi-dash/shared/consent";
import {
  DATA_RIGHTS_CHANNEL_LABELS,
  DATA_RIGHTS_KIND_LABELS,
  DATA_RIGHTS_STATUS_LABELS,
  DATA_RIGHTS_TEXT_MAX,
} from "@pi-dash/shared/data-rights";
import { useForm } from "@tanstack/react-form";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { log } from "evlog";
import { toast } from "sonner";
import z from "zod";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { SelectField } from "@/components/form/select-field";
import { TextareaField } from "@/components/form/textarea-field";
import { DetailSheetHeader } from "@/components/shared/detail-sheet-header";
import { Sheet, SheetContent } from "@/components/shared/responsive-sheet";
import { closeDataRightsRequestFn } from "@/functions/data-rights";
import { DATE } from "@/lib/date-formats";

import { dataRightsDueDate } from "./data-rights-table";

const ANSWER_OPTIONS = [
  { label: "Done", value: "done" },
  { label: "Refused", value: "refused" },
];

const answerSchema = z.object({
  outcome: z
    .string()
    .trim()
    .min(1, "Say what we did, or why we refused")
    .max(DATA_RIGHTS_TEXT_MAX),
  status: z.enum(["done", "refused"], { error: "Choose done or refused" }),
});

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="text-sm whitespace-pre-wrap">{value || "—"}</span>
    </div>
  );
}

function AnswerForm({
  onAnswered,
  request,
}: {
  onAnswered: () => void;
  request: DataRightsRequestRow;
}) {
  const close = useServerFn(closeDataRightsRequestFn);
  const form = useForm({
    defaultValues: {
      outcome: "",
      status: "" as "" | "done" | "refused",
    },
    onSubmit: async ({ value }) => {
      try {
        await close({ data: { id: request.id, ...answerSchema.parse(value) } });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error({
          action: "dataRights.close",
          caughtError: message,
          component: "RequestDetailSheet",
          entityId: request.id,
        });
        toast.error("Couldn't record the answer", { description: message });
        return;
      }
      toast.success("Answer recorded");
      onAnswered();
    },
    validators: { onChange: answerSchema, onSubmit: answerSchema },
  });

  return (
    <FormLayout className="flex flex-col gap-4" form={form}>
      <h3 className="text-sm font-medium">Record the answer</h3>
      <p className="text-muted-foreground text-sm">
        Reply to them first, from {DATA_PROTECTION_CONTACT.email}. A refusal has
        to give the reason and say they can complain to the Data Protection
        Board of India.
      </p>
      <SelectField
        isRequired
        label="Outcome"
        name="status"
        options={ANSWER_OPTIONS}
        placeholder="Choose"
      />
      <TextareaField
        isRequired
        label="What we did"
        maxLength={DATA_RIGHTS_TEXT_MAX}
        name="outcome"
        placeholder="For example: sent their data by email on 3 Dec."
      />
      <FormActions submitLabel="Record answer" submittingLabel="Saving..." />
    </FormLayout>
  );
}

export function RequestDetailSheet({
  onAnswered,
  onOpenChange,
  request,
}: {
  onAnswered: () => void;
  onOpenChange: (open: boolean) => void;
  request: DataRightsRequestRow | null;
}) {
  return (
    <Sheet onOpenChange={onOpenChange} open={request !== null}>
      <SheetContent>
        {request ? (
          <>
            <DetailSheetHeader
              badge={
                <Badge
                  variant={request.status === "open" ? "default" : "outline"}
                >
                  {DATA_RIGHTS_STATUS_LABELS[request.status]}
                </Badge>
              }
              meta={[request.requesterName, request.requesterContact]}
              title={DATA_RIGHTS_KIND_LABELS[request.kind]}
            />
            <div className="flex flex-col gap-6 px-6 pb-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <Row
                  label="Received"
                  value={format(request.receivedAt, DATE)}
                />
                <Row
                  label="Came by"
                  value={DATA_RIGHTS_CHANNEL_LABELS[request.channel]}
                />
                {request.status === "open" ? (
                  <Row
                    label="Answer by"
                    value={format(dataRightsDueDate(request), DATE)}
                  />
                ) : null}
              </div>
              <Row label="What they said" value={request.details} />
              {request.status === "open" ? (
                <AnswerForm
                  key={request.id}
                  onAnswered={onAnswered}
                  request={request}
                />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Row
                    label="Answered"
                    value={
                      request.closedAt
                        ? `${format(request.closedAt, DATE)}${request.closedByName ? ` by ${request.closedByName}` : ""}`
                        : null
                    }
                  />
                  <div className="sm:col-span-2">
                    <Row label="What we did" value={request.outcome} />
                  </div>
                </div>
              )}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
