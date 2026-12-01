import {
  DATA_RIGHTS_CHANNEL_LABELS,
  DATA_RIGHTS_KIND_LABELS,
  DATA_RIGHTS_TEXT_MAX,
  dataRightsKindValues,
} from "@pi-dash/shared/data-rights";
import { useForm } from "@tanstack/react-form";
import { useServerFn } from "@tanstack/react-start";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { DateField } from "@/components/form/date-field";
import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { SelectField } from "@/components/form/select-field";
import { TextareaField } from "@/components/form/textarea-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/shared/responsive-dialog";
import { logDataRightsRequestFn } from "@/functions/data-rights";

const KIND_OPTIONS = dataRightsKindValues.map((value) => ({
  label: DATA_RIGHTS_KIND_LABELS[value],
  value,
}));

// Requests made in the dashboard log themselves.
const CHANNEL_OPTIONS = (["email", "other"] as const).map((value) => ({
  label: DATA_RIGHTS_CHANNEL_LABELS[value],
  value,
}));

const schema = z.object({
  channel: z.enum(["email", "other"]),
  details: z.string().trim().max(DATA_RIGHTS_TEXT_MAX),
  kind: z.enum(dataRightsKindValues, { error: "Choose what they asked for" }),
  receivedAt: z.date({ error: "Pick the day it came in" }),
  requesterContact: z.string().trim().min(1, "Add an email or phone number"),
  requesterName: z.string().trim().min(1, "Add their name"),
});

type Values = z.input<typeof schema>;

function LogRequestForm({
  onLogged,
  onOpenChange,
}: {
  onLogged: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const logRequest = useServerFn(logDataRightsRequestFn);
  const form = useForm({
    defaultValues: {
      channel: "email",
      details: "",
      kind: "" as Values["kind"],
      receivedAt: new Date(),
      requesterContact: "",
      requesterName: "",
    } as Values,
    onSubmit: async ({ value }) => {
      try {
        await logRequest({ data: schema.parse(value) });
      } catch (error) {
        log.error({
          action: "dataRights.log",
          caughtError: error instanceof Error ? error.message : String(error),
          component: "LogRequestDialog",
        });
        toast.error("Couldn't log the request. Try again.");
        return;
      }
      toast.success("Request logged");
      onLogged();
      onOpenChange(false);
    },
    validators: { onChange: schema, onSubmit: schema },
  });

  return (
    <FormLayout className="flex flex-col gap-4" form={form}>
      <InputField isRequired label="Their name" name="requesterName" />
      <InputField
        description="Where to send the answer."
        isRequired
        label="Email or phone"
        name="requesterContact"
      />
      <SelectField
        isRequired
        label="What they asked for"
        name="kind"
        options={KIND_OPTIONS}
        placeholder="Choose"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <DateField
          isRequired
          label="Received"
          maxDate={new Date()}
          name="receivedAt"
        />
        <SelectField
          isRequired
          label="Came by"
          name="channel"
          options={CHANNEL_OPTIONS}
        />
      </div>
      <TextareaField
        label="What they said"
        maxLength={DATA_RIGHTS_TEXT_MAX}
        name="details"
        placeholder="Summarise the request. Leave out anything they didn't need to share."
      />
      <FormActions
        onCancel={() => onOpenChange(false)}
        submitLabel="Log request"
        submittingLabel="Logging..."
      />
    </FormLayout>
  );
}

export function LogRequestDialog({
  onLogged,
  onOpenChange,
  open,
}: {
  onLogged: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [formKey, setFormKey] = useState(0);
  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setFormKey((k) => k + 1);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log a request</DialogTitle>
          <DialogDescription>
            For a request about someone's data that came in by email or another
            way. We aim to answer within 30 days.
          </DialogDescription>
        </DialogHeader>
        <LogRequestForm
          key={formKey}
          onLogged={onLogged}
          onOpenChange={onOpenChange}
        />
      </DialogContent>
    </Dialog>
  );
}
