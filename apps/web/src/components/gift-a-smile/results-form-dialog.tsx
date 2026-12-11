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
import { TextareaField } from "@/components/form/textarea-field";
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

/** One photo per line: its link, a space, then what the photo shows. */
function parsePhotos(text: string): { alt: string; url: string }[] | null {
  const photos: { alt: string; url: string }[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const gap = trimmed.search(/\s/);
    const url = gap === -1 ? trimmed : trimmed.slice(0, gap);
    const alt = gap === -1 ? "" : trimmed.slice(gap).trim();
    if (!(httpsLink.safeParse(url).success && alt) || alt.length > 200) {
      return null;
    }
    photos.push({ alt, url });
  }
  return photos.length > 12 ? null : photos;
}

const formSchema = z.object({
  photos: z
    .string()
    .refine(
      (value) => parsePhotos(value) !== null,
      "Each line needs an https link, then a short description. Twelve photos at most."
    ),
  photosUrl: httpsLink,
});

interface ResultsFormProps {
  campaign: GiftCampaignView;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

function ResultsForm({ campaign, onOpenChange, onSaved }: ResultsFormProps) {
  const publish = useServerFn(publishGiftResults);
  const form = useForm({
    defaultValues: {
      photos: campaign.resultPhotos
        .map((photo) => `${photo.url} ${photo.alt}`)
        .join("\n"),
      photosUrl: campaign.photosUrl ?? "",
    },
    onSubmit: async ({ value }) => {
      const photos = parsePhotos(value.photos) ?? [];
      try {
        await publish({
          data: {
            campaignId: campaign.id,
            photos,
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
      <TextareaField
        description="Group photos only, approved for the public. One per line: the image link, a space, then what the photo shows."
        label="Photos on the website"
        name="photos"
        rows={5}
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

/** Publishes the season's totals and photos to the website's feed. */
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
