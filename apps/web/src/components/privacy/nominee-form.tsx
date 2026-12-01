import type { Nominee } from "@pi-dash/db/queries/nominee";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { nomineeSchema } from "@pi-dash/shared/data-rights";
import { useForm } from "@tanstack/react-form";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { saveMyNomineeFn } from "@/functions/my-data";

async function save(nominee: Nominee | null): Promise<boolean> {
  try {
    await saveMyNomineeFn({ data: { nominee } });
    return true;
  } catch (error) {
    log.error({
      action: "saveMyNominee",
      component: "NomineeForm",
      error: error instanceof Error ? error.message : String(error),
    });
    toast.error("Couldn't save your nominee. Try again.");
    return false;
  }
}

/**
 * The nomination right (DPDP s.14): someone to see, correct or delete the
 * person's data if they die or can't act for themselves.
 */
export function NomineeForm({ initial }: { initial: Nominee | null }) {
  const [saved, setSaved] = useState(initial);
  const [removing, setRemoving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const form = useForm({
    defaultValues: saved ?? { contact: "", name: "", relationship: "" },
    onSubmit: async ({ value }) => {
      const nominee = nomineeSchema.parse(value);
      if (await save(nominee)) {
        setSaved(nominee);
        toast.success("Nominee saved");
      }
    },
    validators: { onChange: nomineeSchema, onSubmit: nomineeSchema },
  });

  const remove = async () => {
    setRemoving(true);
    if (await save(null)) {
      setSaved(null);
      setFormKey((k) => k + 1);
      toast.success("Nominee removed");
    }
    setRemoving(false);
  };

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Nominee</h3>
      <p className="text-muted-foreground text-sm">
        Someone who can see, correct or delete your data if you die or can't act
        for yourself. We'll ask them for proof before acting.
      </p>
      <FormLayout className="flex flex-col gap-4" form={form} key={formKey}>
        <div className="grid gap-4 sm:grid-cols-3">
          <InputField isRequired label="Their name" name="name" />
          <InputField isRequired label="Email or phone" name="contact" />
          <InputField
            isRequired
            label="Relationship"
            name="relationship"
            placeholder="For example, sister"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <FormActions
            submitLabel={saved ? "Update nominee" : "Save nominee"}
            submittingLabel="Saving..."
          />
          {saved ? (
            <Button
              disabled={removing}
              onClick={remove}
              type="button"
              variant="outline"
            >
              Remove nominee
            </Button>
          ) : null}
        </div>
      </FormLayout>
    </div>
  );
}
