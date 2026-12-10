import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { useForm } from "@tanstack/react-form";
import { useServerFn } from "@tanstack/react-start";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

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
import { publishGiftResults } from "@/functions/gift-a-smile";
import type { GiftCampaignView } from "@/lib/gift-a-smile/schema";

const httpsLink = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value.startsWith("https://"), "Use an https link");

const formSchema = z.object({ photosUrl: httpsLink });

interface ResultsFormProps {
  campaign: GiftCampaignView;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

function ResultsForm({ campaign, onOpenChange, onSaved }: ResultsFormProps) {
  const publish = useServerFn(publishGiftResults);
  const form = useForm({
    defaultValues: {
      photosUrl: campaign.photosUrl ?? "",
    },
    onSubmit: async ({ value }) => {
      try {
        await publish({
          data: {
            campaignId: campaign.id,
            photosUrl: value.photosUrl.trim(),
          },
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Something went wrong";
        log.error({
          action: "giftResults.publish",
          caughtError: message,
          component: "ResultsFormDialog",
        });
        toast.error("Couldn't publish the results", { description: message });
        return;
      }
      toast.success("Results published");
      onSaved();
      onOpenChange(false);
    },
    validators: { onChange: formSchema, onSubmit: formSchema },
  });
  const cancel = useEventCallback(() => onOpenChange(false));
  return (
    <FormLayout form={form}>
      <InputField
        description="Where donors see the handover photos. The delivery note links to it."
        isRequired
        label="Photos link"
        name="photosUrl"
        placeholder="https://"
      />
      <FormActions
        disableWhenInvalid={false}
        onCancel={cancel}
        submitLabel="Publish results"
        submittingLabel="Publishing..."
      />
    </FormLayout>
  );
}

/** Publishes the season's totals and the approved photos to the website's feed. */
export function ResultsFormDialog({
  open,
  ...props
}: ResultsFormProps & { open: boolean }) {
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
          <DialogTitle>Publish results</DialogTitle>
          <DialogDescription className="sr-only">
            The totals and photos the website shows once the gifts are handed
            over.
          </DialogDescription>
        </DialogHeader>
        {open ? <ResultsForm key={formKey} {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}
