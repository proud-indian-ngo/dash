import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { formatPaise } from "@pi-dash/shared/money";
import { useForm } from "@tanstack/react-form";
import { useServerFn } from "@tanstack/react-start";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";
import { uuidv7 } from "uuidv7";
import z from "zod";

import { CheckboxField } from "@/components/form/checkbox-field";
import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { SelectField } from "@/components/form/select-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/shared/responsive-dialog";
import { saveGiftWish } from "@/functions/gift-a-smile";
import {
  type GiftCampaignView,
  type GiftWishRow,
  SAME_AS_LISTED,
  wishInputSchema,
} from "@/lib/gift-a-smile/schema";

const shape = wishInputSchema.shape;
const formSchema = z.object({
  age: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, "Enter the age in years"),
  centre: shape.centre,
  className: shape.className,
  firstName: shape.firstName,
  fullName: shape.fullName,
  gender: shape.gender,
  itemId: z.string().min(1, "Pick an Item"),
  neighbourhood: shape.neighbourhood,
  sameAsListed: z.boolean(),
});

function WishForm({
  campaign,
  onOpenChange,
  onSaved,
  wish,
}: {
  campaign: GiftCampaignView;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  wish: GiftWishRow | null;
}) {
  const save = useServerFn(saveGiftWish);
  const [wishId] = useState(() => wish?.id ?? uuidv7());
  // A Wish a donor is paying for or has paid keeps its Item and price.
  const itemLocked = wish !== null && wish.state !== "available";
  // Shown once the dashboard finds an identical Wish, so a twin can still be added.
  const [repeated, setRepeated] = useState(false);

  const form = useForm({
    defaultValues: {
      age: wish ? String(wish.age) : "",
      centre: wish?.centre ?? "",
      className: wish?.className ?? "",
      firstName: wish?.firstName ?? "",
      fullName: wish?.fullName ?? "",
      gender: wish?.gender ?? "",
      itemId: campaign.items.find((item) => item.name === wish?.item)?.id ?? "",
      neighbourhood: wish?.neighbourhood ?? "",
      sameAsListed: false,
    },
    onSubmit: async ({ value }) => {
      const input = wishInputSchema.safeParse({
        ...value,
        age: Number(value.age),
        campaignId: campaign.id,
        id: wishId,
        mode: wish ? "update" : "create",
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
          action: wish ? "giftWish.update" : "giftWish.create",
          caughtError: message,
          component: "WishFormDialog",
        });
        if (message === SAME_AS_LISTED) {
          setRepeated(true);
        }
        toast.error(wish ? "Couldn't save the Wish" : "Couldn't add the Wish", {
          description: message,
        });
        return;
      }
      toast.success(wish ? "Wish saved" : "Wish added");
      onSaved();
      onOpenChange(false);
    },
    validators: { onChange: formSchema, onSubmit: formSchema },
  });
  const cancel = useEventCallback(() => onOpenChange(false));

  return (
    <FormLayout form={form}>
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField
          description="Stays in the dashboard. The website never shows it."
          isRequired
          label="Child name"
          name="fullName"
        />
        <InputField
          description="Printed on the card."
          isRequired
          label="First name"
          name="firstName"
        />
        <InputField inputMode="numeric" isRequired label="Age" name="age" />
        <InputField isRequired label="Gender" name="gender" />
        <InputField isRequired label="Class" name="className" />
        <InputField isRequired label="Centre" name="centre" />
      </div>
      <InputField
        description="The public place label, for example Bellandur, Bengaluru."
        isRequired
        label="Neighbourhood"
        name="neighbourhood"
      />
      <SelectField
        description={
          itemLocked
            ? "A donor is paying for this Wish or has paid, so its Item and price stay."
            : "The price comes from the Item."
        }
        disabled={itemLocked}
        isRequired
        label="Item"
        name="itemId"
        options={campaign.items.map((item) => ({
          label: `${item.name} (${formatPaise(item.pricePaise)})`,
          value: item.id,
        }))}
        placeholder="Pick an Item"
      />
      {repeated ? (
        <CheckboxField
          description="Tick only when another child has the same name, centre, class, gender, age and Item."
          label="This is a different child, for example a twin"
          name="sameAsListed"
        />
      ) : null}
      <FormActions
        disableWhenInvalid={false}
        onCancel={cancel}
        submitLabel={wish ? "Save Wish" : "Add Wish"}
        submittingLabel="Saving..."
      />
    </FormLayout>
  );
}

export function WishFormDialog({
  campaign,
  onOpenChange,
  onSaved,
  open,
  wish,
}: {
  campaign: GiftCampaignView;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  open: boolean;
  wish: GiftWishRow | null;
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
      <DialogContent className="sm:max-w-(--dialog-lg)">
        <DialogHeader>
          <DialogTitle>{wish ? "Correct Wish" : "Add Wish"}</DialogTitle>
          <DialogDescription className="sr-only">
            The child's details and the gift they wished for
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <WishForm
            campaign={campaign}
            key={formKey}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
            wish={wish}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
