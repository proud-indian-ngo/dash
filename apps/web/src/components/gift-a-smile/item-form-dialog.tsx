import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { paiseToRupees, tryRupeesToPaise } from "@pi-dash/shared/money";
import { useForm } from "@tanstack/react-form";
import { useServerFn } from "@tanstack/react-start";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";
import { uuidv7 } from "uuidv7";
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
import { saveGiftItem } from "@/functions/gift-a-smile";
import { type GiftItemView, itemInputSchema } from "@/lib/gift-a-smile/schema";

const formSchema = z.object({
  name: itemInputSchema.shape.name,
  price: z
    .string()
    .trim()
    .regex(/^\d{1,7}$/, "Enter the price in whole rupees")
    .refine((value) => Number(value) >= 1, "Price must be at least ₹1"),
});

function ItemForm({
  campaignId,
  item,
  onOpenChange,
  onSaved,
}: {
  campaignId: string;
  item: GiftItemView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const save = useServerFn(saveGiftItem);
  const [itemId] = useState(() => item?.id ?? uuidv7());
  const form = useForm({
    defaultValues: {
      name: item?.name ?? "",
      price: item ? String(Number(paiseToRupees(item.pricePaise))) : "",
    },
    onSubmit: async ({ value }) => {
      const input = itemInputSchema.safeParse({
        campaignId,
        id: itemId,
        name: value.name,
        pricePaise: tryRupeesToPaise(value.price) ?? 0,
      });
      if (!input.success) {
        toast.error(input.error.issues[0]?.message ?? "Check the form");
        return;
      }
      try {
        await save({ data: input.data });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Something went wrong";
        log.error({
          action: "giftItem.save",
          caughtError: message,
          component: "ItemFormDialog",
        });
        toast.error("Couldn't save the Item", { description: message });
        return;
      }
      toast.success(item ? "Item saved" : "Item added");
      onSaved();
      onOpenChange(false);
    },
    validators: { onChange: formSchema, onSubmit: formSchema },
  });
  const cancel = useEventCallback(() => onOpenChange(false));

  return (
    <FormLayout form={form}>
      <InputField
        description="As the public wishlist shows it, for example Badminton set."
        isRequired
        label="Item"
        name="name"
      />
      <InputField
        description={
          item && item.wishCount > 0
            ? "A new price reaches Wishes that are still Available. A Wish a donor is paying for or has paid keeps its price."
            : "All-in, in whole rupees: what a donor pays for this gift."
        }
        inputMode="numeric"
        isRequired
        label="Price (₹)"
        name="price"
      />
      <FormActions
        disableWhenInvalid={false}
        onCancel={cancel}
        submitLabel={item ? "Save Item" : "Add Item"}
        submittingLabel="Saving..."
      />
    </FormLayout>
  );
}

export function ItemFormDialog({
  campaignId,
  item,
  onOpenChange,
  onSaved,
  open,
}: {
  campaignId: string;
  item: GiftItemView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  open: boolean;
}) {
  const [formKey, setFormKey] = useState(0);
  const handleOpenChange = useEventCallback((nextOpen: boolean) => {
    if (nextOpen) {
      setFormKey((k) => k + 1);
    }
    onOpenChange(nextOpen);
  });
  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent className="sm:max-w-(--dialog-sm)">
        <DialogHeader>
          <DialogTitle>{item ? "Edit Item" : "Add Item"}</DialogTitle>
          <DialogDescription className="sr-only">
            A gift children could choose, with its all-in price
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ItemForm
            campaignId={campaignId}
            item={item}
            key={formKey}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
