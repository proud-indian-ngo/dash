import { Delete02Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { Label } from "@pi-dash/design-system/components/ui/label";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { queries } from "@pi-dash/zero/queries";
import { useQuery } from "@rocicorp/zero/react";
import { useForm } from "@tanstack/react-form";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";
import { uuidv7 } from "uuidv7";
import z from "zod";

import { DateField } from "@/components/form/date-field";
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
import { saveGiftCampaign } from "@/functions/gift-a-smile";
import {
  campaignInputSchema,
  type GiftCampaignView,
} from "@/lib/gift-a-smile/schema";
import { localDateToIso } from "@/lib/local-date";

const MAX_HANDOVER_DAYS = 10;
/** DateField stops at this month by default; handover days are usually in the next year. */
const FUTURE_MONTH = new Date(2100, 11, 1);
/** The select's value for "not earmarked"; a select cannot hold an empty one. */
const NO_PROGRAMME = "none";
const DATE_TIME_INPUT = "yyyy-MM-dd'T'HH:mm";

const dateTime = (label: string) =>
  z
    .string()
    .min(1, `${label} is required`)
    .refine((value) => !Number.isNaN(new Date(value).getTime()), {
      message: "Enter a date and time",
    });

const formSchema = z
  .object({
    closesAt: dateTime("Closing time"),
    handoverDays: z.array(
      z.object({
        date: z.date({ error: "Pick the day or remove the row" }),
        /** Stable React key for the row; never sent to the server. */
        key: z.string(),
      })
    ),
    opensAt: dateTime("Opening time"),
    programmeId: z.string(),
    slug: campaignInputSchema.shape.slug,
    title: campaignInputSchema.shape.title,
  })
  .refine(
    (value) =>
      new Date(value.closesAt).getTime() > new Date(value.opensAt).getTime(),
    { message: "The wishlist must close after it opens", path: ["closesAt"] }
  );

interface HandoverDay {
  date: Date | undefined;
  key: string;
}

interface FormValues {
  closesAt: string;
  handoverDays: HandoverDay[];
  opensAt: string;
  programmeId: string;
  slug: string;
  title: string;
}

interface ArrayFieldApi {
  pushValue: (value: HandoverDay) => void;
  removeValue: (index: number) => void;
  state: { value: HandoverDay[] };
}

function valuesFor(campaign: GiftCampaignView | null): FormValues {
  if (!campaign) {
    return {
      closesAt: "",
      handoverDays: [],
      opensAt: "",
      programmeId: NO_PROGRAMME,
      slug: "",
      title: "",
    };
  }
  return {
    closesAt: format(new Date(campaign.closesAt), DATE_TIME_INPUT),
    handoverDays: campaign.handoverDates.map((day) => ({
      // A calendar day, shown as that day whatever the browser's time zone.
      date: new Date(`${day}T00:00:00`),
      key: uuidv7(),
    })),
    opensAt: format(new Date(campaign.opensAt), DATE_TIME_INPUT),
    programmeId: campaign.programmeId ?? NO_PROGRAMME,
    slug: campaign.slug,
    title: campaign.title,
  };
}

function HandoverDayRow({
  index,
  onRemove,
}: {
  index: number;
  onRemove: (index: number) => void;
}) {
  const handleRemove = useEventCallback(() => onRemove(index));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_32px] items-start gap-2">
      <DateField
        endMonth={FUTURE_MONTH}
        hideLabel
        label={`Handover day ${index + 1}`}
        name={`handoverDays[${index}].date`}
        placeholder="Pick the day"
      />
      <Button
        aria-label={`Remove handover day ${index + 1}`}
        onClick={handleRemove}
        size="icon"
        type="button"
        variant="ghost"
      >
        <HugeiconsIcon className="size-4" icon={Delete02Icon} strokeWidth={2} />
      </Button>
    </div>
  );
}

function CampaignForm({
  campaign,
  onOpenChange,
  onSaved,
}: {
  campaign: GiftCampaignView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const save = useServerFn(saveGiftCampaign);
  const isEdit = campaign !== null;
  const [programmes] = useQuery(queries.programme.active());
  const programmeOptions = [
    { label: "Not earmarked", value: NO_PROGRAMME },
    ...programmes.map((p) => ({ label: p.name, value: p.id })),
  ];
  // Fixed for the life of the form so a retried create cannot duplicate.
  const [campaignId] = useState(() => campaign?.id ?? uuidv7());

  const form = useForm({
    defaultValues: valuesFor(campaign),
    onSubmit: async ({ value }) => {
      const input = campaignInputSchema.safeParse({
        closesAt: new Date(value.closesAt).getTime(),
        handoverDates: value.handoverDays.map((day) =>
          localDateToIso(day.date)
        ),
        id: campaignId,
        mode: isEdit ? "update" : "create",
        opensAt: new Date(value.opensAt).getTime(),
        programmeId:
          value.programmeId === NO_PROGRAMME ? null : value.programmeId,
        slug: value.slug,
        title: value.title,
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
          action: isEdit ? "giftCampaign.update" : "giftCampaign.create",
          caughtError: message,
          component: "CampaignFormDialog",
        });
        toast.error(
          isEdit
            ? "Couldn't save the Campaign"
            : "Couldn't create the Campaign",
          { description: message }
        );
        return;
      }
      toast.success(isEdit ? "Campaign saved" : "Campaign created");
      onSaved();
      onOpenChange(false);
    },
    validators: { onChange: formSchema, onSubmit: formSchema },
  });
  const cancel = useEventCallback(() => onOpenChange(false));

  return (
    <FormLayout form={form}>
      <InputField
        description="For example: Gift a Smile 2027."
        isRequired
        label="Title"
        name="title"
      />
      <InputField
        description="The season's name in the website feed, for example 2027."
        isRequired
        label="Short name"
        name="slug"
      />
      <SelectField
        description="Each Wish donation is recorded under this programme."
        label="Earmark donations for"
        name="programmeId"
        options={programmeOptions}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField
          isRequired
          label="Wishlist opens"
          name="opensAt"
          type="datetime-local"
        />
        <InputField
          isRequired
          label="Wishlist closes"
          name="closesAt"
          type="datetime-local"
        />
      </div>
      <form.Field mode="array" name="handoverDays">
        {(rawField: unknown) => {
          const arrayField = rawField as ArrayFieldApi;
          const days = arrayField.state.value;
          return (
            <div className="flex flex-col gap-2">
              <Label>Handover days</Label>
              {days.map((day, index) => (
                <HandoverDayRow
                  index={index}
                  key={day.key}
                  onRemove={arrayField.removeValue}
                />
              ))}
              <Button
                className="self-start"
                disabled={days.length >= MAX_HANDOVER_DAYS}
                onClick={() =>
                  arrayField.pushValue({ date: undefined, key: uuidv7() })
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  className="size-4"
                  icon={PlusSignIcon}
                  strokeWidth={2}
                />
                Add handover day
              </Button>
            </div>
          );
        }}
      </form.Field>
      <FormActions
        disableWhenInvalid={false}
        onCancel={cancel}
        submitLabel={isEdit ? "Save Campaign" : "Create Campaign"}
        submittingLabel={isEdit ? "Saving..." : "Creating..."}
      />
    </FormLayout>
  );
}

export function CampaignFormDialog({
  campaign,
  onOpenChange,
  onSaved,
  open,
}: {
  campaign: GiftCampaignView | null;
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
      <DialogContent className="sm:max-w-(--dialog-md)">
        <DialogHeader>
          <DialogTitle>
            {campaign ? "Edit Campaign" : "New Campaign"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            The season's title, short name, opening and closing times and
            handover days
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <CampaignForm
            campaign={campaign}
            key={formKey}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
