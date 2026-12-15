import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { useForm } from "@tanstack/react-form";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";
import type z from "zod";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/shared/responsive-dialog";

export interface GiftField {
  description?: string;
  label: string;
  name: string;
  placeholder?: string;
  required?: boolean;
  type?: "date" | "text";
}

interface FieldsDialogProps {
  description: string;
  errorTitle: string;
  fields: GiftField[];
  initial: Record<string, string>;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  save: (values: Record<string, string>) => Promise<unknown>;
  schema: z.ZodType<Record<string, string>, Record<string, string>>;
  submitLabel: string;
  successMessage: string;
  title: string;
}

function FieldsForm(props: FieldsDialogProps) {
  const form = useForm({
    defaultValues: props.initial,
    onSubmit: async ({ value }) => {
      const failure = await props.save(value).then(
        () => null,
        (error: unknown) =>
          error instanceof Error ? error.message : "Something went wrong"
      );
      if (failure !== null) {
        log.error({
          action: "giftFields.save",
          caughtError: failure,
          component: "GiftFieldsDialog",
        });
        toast.error(props.errorTitle, { description: failure });
        return;
      }
      toast.success(props.successMessage);
      props.onSaved();
      props.onOpenChange(false);
    },
    validators: { onChange: props.schema, onSubmit: props.schema },
  });
  const cancel = useEventCallback(() => props.onOpenChange(false));
  return (
    <FormLayout form={form}>
      {props.fields.map((field) => (
        <InputField
          description={field.description}
          isRequired={field.required}
          key={field.name}
          label={field.label}
          name={field.name}
          placeholder={field.placeholder}
          type={field.type ?? "text"}
        />
      ))}
      <FormActions
        disableWhenInvalid={false}
        onCancel={cancel}
        submitLabel={props.submitLabel}
        submittingLabel="Saving..."
      />
    </FormLayout>
  );
}

/** A dialog of a few plain text or date fields, for the Companies screen. */
export function GiftFieldsDialog({
  open,
  ...props
}: FieldsDialogProps & { open: boolean }) {
  const [formKey, setFormKey] = useState(0);
  const handleOpenChange = useEventCallback((nextOpen: boolean) => {
    if (nextOpen) {
      setFormKey((k) => k + 1);
    }
    props.onOpenChange(nextOpen);
  });
  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent className="sm:max-w-(--dialog-sm)">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </DialogHeader>
        {open ? <FieldsForm key={formKey} {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}
