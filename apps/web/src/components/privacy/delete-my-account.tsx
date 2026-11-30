import { Button } from "@pi-dash/design-system/components/ui/button";
import { useZero } from "@rocicorp/zero/react";
import { useForm } from "@tanstack/react-form";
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
import { deleteMyAccountFn } from "@/functions/my-data";
import { invalidateAuthCache } from "@/lib/auth-cache";
import { signOut } from "@/lib/sign-out";

const schema = z.object({
  password: z.string().min(1, "Enter your password"),
});

function DeleteForm({
  onOpenChange,
}: {
  onOpenChange: (open: boolean) => void;
}) {
  const zero = useZero();
  const form = useForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) => {
      try {
        await deleteMyAccountFn({ data: value });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error({
          action: "deleteMyAccount",
          caughtError: message,
          component: "DeleteMyAccount",
        });
        toast.error("Couldn't delete your account", { description: message });
        return;
      }
      toast.success("Your account is deleted");
      invalidateAuthCache();
      // The session is gone with the account; this clears the browser's copy.
      await signOut(zero).catch(() => undefined);
      window.location.replace("/login");
    },
    validators: { onChange: schema, onSubmit: schema },
  });

  return (
    <FormLayout className="flex flex-col gap-4" form={form}>
      <InputField
        autoComplete="current-password"
        isRequired
        label="Your password"
        name="password"
        type="password"
      />
      <FormActions
        onCancel={() => onOpenChange(false)}
        submitLabel="Delete my account"
        submitVariant="destructive"
        submittingLabel="Deleting..."
      />
    </FormLayout>
  );
}

/** The erasure right (DPDP s.12(3)), with what we must keep spelled out. */
export function DeleteMyAccount() {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const handleOpenChange = (next: boolean) => {
    if (next) {
      setFormKey((k) => k + 1);
    }
    setOpen(next);
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <h3 className="text-sm font-medium">Delete your account</h3>
      <p className="text-muted-foreground text-sm">
        Removes your name, email and phone, signs you out everywhere and takes
        you out of our WhatsApp groups. This can't be undone.
      </p>
      <Button
        onClick={() => handleOpenChange(true)}
        type="button"
        variant="destructive"
      >
        Delete my account
      </Button>
      <Dialog onOpenChange={handleOpenChange} open={open}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              We'll remove your name, email, phone, bank accounts, team places
              and upcoming events. Claims and payments, and the events you
              attended, stay in our records without your name, as the law
              requires. Enter your password to confirm.
            </DialogDescription>
          </DialogHeader>
          <DeleteForm key={formKey} onOpenChange={handleOpenChange} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
