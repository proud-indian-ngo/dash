import { Input } from "@pi-dash/design-system/components/ui/input";
import { Label } from "@pi-dash/design-system/components/ui/label";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { ALLOWED_IMAGE_TYPES } from "@pi-dash/shared/constants";
import { useForm } from "@tanstack/react-form";
import { log } from "evlog";
import { type ChangeEvent, useState } from "react";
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
import { deleteTemporaryUpload } from "@/functions/attachments";
import { getGiftImageUploadUrl } from "@/functions/gift-a-smile";

type ImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

interface ImageUploadDialogProps {
  description: string;
  /** Asks for what the image shows, the website's alt text. */
  describe?: { help: string; label: string };
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  open: boolean;
  /** Stores the uploaded file; it is discarded when this throws. */
  save: (key: string, alt: string) => Promise<unknown>;
  submitLabel: string;
  title: string;
}

/** Puts the file in R2 and hands its temporary key to `save`; discards it if that fails. */
async function uploadImage(
  file: File,
  save: (key: string) => Promise<unknown>
): Promise<void> {
  const { key, presignedUrl } = await getGiftImageUploadUrl({
    data: {
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type as ImageType,
    },
  });
  try {
    const put = await fetch(presignedUrl, {
      body: file,
      headers: { "Content-Type": file.type },
      method: "PUT",
    });
    if (!put.ok) {
      throw new Error(`Upload failed: ${put.status}`);
    }
    await save(key);
  } catch (error) {
    await deleteTemporaryUpload({ data: { key } }).catch(() => undefined);
    throw error;
  }
}

function ImageUploadForm({
  describe,
  onOpenChange,
  onSaved,
  save,
  submitLabel,
}: Omit<ImageUploadDialogProps, "description" | "open" | "title">) {
  const [file, setFile] = useState<File | null>(null);
  const pickFile = useEventCallback((event: ChangeEvent<HTMLInputElement>) =>
    setFile(event.target.files?.[0] ?? null)
  );
  const schema = z.object({
    alt: describe
      ? z.string().trim().min(1, "Say what the photo shows").max(200)
      : z.string(),
  });
  const form = useForm({
    defaultValues: { alt: "" },
    onSubmit: async ({ value }) => {
      if (
        !(
          file && (ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)
        )
      ) {
        toast.error("Choose a JPEG, PNG, WebP or GIF image");
        return;
      }
      try {
        await uploadImage(file, (key) => save(key, value.alt.trim()));
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Something went wrong";
        log.error({
          action: "giftImage.upload",
          caughtError: message,
          component: "ImageUploadDialog",
        });
        toast.error("Couldn't upload the image", { description: message });
        return;
      }
      toast.success("Image uploaded");
      onSaved();
      onOpenChange(false);
    },
    validators: { onChange: schema, onSubmit: schema },
  });
  const cancel = useEventCallback(() => onOpenChange(false));

  return (
    <FormLayout form={form}>
      <div className="grid gap-2">
        <Label htmlFor="gift-image-file">Image</Label>
        <Input
          accept={ALLOWED_IMAGE_TYPES.join(",")}
          id="gift-image-file"
          onChange={pickFile}
          type="file"
        />
      </div>
      {describe ? (
        <InputField
          description={describe.help}
          isRequired
          label={describe.label}
          name="alt"
        />
      ) : null}
      <FormActions
        disableWhenInvalid={false}
        onCancel={cancel}
        submitLabel={submitLabel}
        submittingLabel="Uploading..."
      />
    </FormLayout>
  );
}

/** Uploads one image to R2, then hands its key to `save`. */
export function ImageUploadDialog({
  description,
  open,
  title,
  ...props
}: ImageUploadDialogProps) {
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
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {open ? <ImageUploadForm key={formKey} {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}
