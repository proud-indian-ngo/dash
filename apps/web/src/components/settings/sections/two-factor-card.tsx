import { Button } from "@pi-dash/design-system/components/ui/button";
import { useForm } from "@tanstack/react-form";
import { useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { SettingsCard, SettingsRow } from "@/components/settings/settings-ui";
import { StatusBadge } from "@/components/shared/status-badge";
import { TwoFactorEnrolment } from "@/components/two-factor/two-factor-enrolment";
import { authClient } from "@/lib/auth-client";

const disableSchema = z.object({
  password: z.string().min(1, "Enter your password"),
});

function DisableTwoFactorForm({ onClose }: { onClose: () => void }) {
  const form = useForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) => {
      const { error } = await authClient.twoFactor.disable({
        password: value.password,
      });
      if (error) {
        toast.error(error.message ?? "Couldn't turn off two-factor");
        return;
      }
      toast.success("Two-factor authentication turned off");
      onClose();
    },
    validators: { onChange: disableSchema, onSubmit: disableSchema },
  });

  return (
    <FormLayout className="flex max-w-md flex-col gap-4" form={form}>
      <InputField
        autoComplete="current-password"
        isRequired
        label="Password"
        name="password"
        type="password"
      />
      <FormActions
        onCancel={onClose}
        submitLabel="Turn off two-factor"
        submittingLabel="Turning off..."
        submitVariant="destructive"
      />
    </FormLayout>
  );
}

/** Settings > Account: two-factor is optional unless the role requires it. */
export function TwoFactorCard() {
  const { data: session } = authClient.useSession();
  const [mode, setMode] = useState<"disable" | "enable" | null>(null);
  const enabled = session?.user.twoFactorEnabled === true;
  const { twoFactorRequired: required } = useRouteContext({ from: "/_app" });

  let action = null;
  if (!enabled && mode === null) {
    action = (
      <Button onClick={() => setMode("enable")} size="sm" variant="outline">
        Turn on
      </Button>
    );
  } else if (enabled && !required && mode === null) {
    action = (
      <Button onClick={() => setMode("disable")} size="sm" variant="outline">
        Turn off
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SettingsCard title="Two-factor authentication">
        <SettingsRow
          description={
            required
              ? "Required for your role: a code from the app at every log in."
              : "Ask for a code from the app at every log in."
          }
          title="Authenticator app"
        >
          <StatusBadge tone={enabled ? "success" : "neutral"}>
            {enabled ? "On" : "Off"}
          </StatusBadge>
          {action}
        </SettingsRow>
      </SettingsCard>
      {mode === "enable" ? (
        <div className="max-w-md">
          <TwoFactorEnrolment
            onCancel={() => setMode(null)}
            onDone={() => setMode(null)}
          />
        </div>
      ) : null}
      {mode === "disable" ? (
        <DisableTwoFactorForm onClose={() => setMode(null)} />
      ) : null}
    </div>
  );
}
