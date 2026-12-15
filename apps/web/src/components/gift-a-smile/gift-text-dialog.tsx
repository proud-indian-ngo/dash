import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { useForm } from "@tanstack/react-form";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { TextareaField } from "@/components/form/textarea-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/shared/responsive-dialog";

interface TextDialogProps {
  description: string;
  errorTitle: string;
  initial: string;
  label: string;
  maxLength: number;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  required: boolean;
  save: (text: string) => Promise<unknown>;
  submitLabel: string;
  successMessage: string;
  title: string;
}

function TextForm(props: TextDialogProps) {
  const schema = z.object({
    text: props.required
      ? z
          .string()
          .trim()
          .min(1, `${props.label} is required`)
          .max(props.maxLength)
      : z.string().trim().max(props.maxLength),
  });
  const form = useForm({
    defaultValues: { text: props.initial },
    onSubmit: async ({ value }) => {
      try {
        await props.save(value.text.trim());
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Something went wrong";
        log.error({
          action: "giftText.save",
          caughtError: message,
          component: "GiftTextDialog",
        });
        toast.error(props.errorTitle, { description: message });
        return;
      }
      toast.success(props.successMessage);
      props.onSaved();
      props.onOpenChange(false);
    },
    validators: { onChange: schema, onSubmit: schema },
  });
  const cancel = useEventCallback(() => props.onOpenChange(false));
  return (
    <FormLayout form={form}>
      <TextareaField
        description={props.description}
        isRequired={props.required}
        label={props.label}
        name="text"
      />
      <FormActions
        disableWhenInvalid={false}
        onCancel={cancel}
        submitLabel={props.submitLabel}
        submittingLabel="Saving..."
      />
    </FormLayout>
  );
}

/** A dialog that edits one short text: a Message's words, or a substitute note. */
export function GiftTextDialog({
  open,
  ...props
}: TextDialogProps & { open: boolean }) {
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
          <DialogDescription className="sr-only">
            {props.description}
          </DialogDescription>
        </DialogHeader>
        {open ? <TextForm key={formKey} {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}
