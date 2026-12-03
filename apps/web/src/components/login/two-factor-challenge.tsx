import { Button } from "@pi-dash/design-system/components/ui/button";
import { useForm } from "@tanstack/react-form";
import { log } from "evlog";
import { useState } from "react";
import z from "zod";

import { CheckboxField } from "@/components/form/checkbox-field";
import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { authClient } from "@/lib/auth-client";

const challengeSchema = z.object({
  code: z.string().trim().min(1, "Enter a code"),
  trustDevice: z.boolean(),
});

/**
 * The second sign-in step for someone with two-factor on. It stays on the
 * login page, so the page's redirect and an assistant's signed OAuth query
 * travel with the verify request as they did with the password.
 */
export function TwoFactorChallenge({
  onCancel,
  onVerified,
}: {
  onCancel: () => void;
  onVerified: (data: { redirect?: boolean } | null) => void;
}) {
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: { code: "", trustDevice: false as boolean },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const body = { code: value.code.trim(), trustDevice: value.trustDevice };
      const { data, error } = useBackupCode
        ? await authClient.twoFactor.verifyBackupCode(body)
        : await authClient.twoFactor.verifyTotp(body);
      if (error) {
        log.error({
          action: useBackupCode ? "verifyBackupCode" : "verifyTotp",
          component: "TwoFactorChallenge",
          error: error.message ?? error.statusText,
        });
        setFormError(
          error.message ?? "That code didn't work. Check it and try again."
        );
        return;
      }
      onVerified(data as { redirect?: boolean } | null);
    },
    validators: { onChange: challengeSchema, onSubmit: challengeSchema },
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          Two-factor authentication
        </h2>
        <p className="text-muted-foreground text-sm">
          {useBackupCode
            ? "Enter one of the backup codes you saved when you turned on two-factor authentication. Each code works once."
            : "Enter the 6-digit code from your authenticator app."}
        </p>
      </div>
      <FormLayout className="space-y-4" form={form}>
        {formError ? (
          <div
            className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
            role="alert"
          >
            {formError}
          </div>
        ) : null}
        <InputField
          autoComplete="one-time-code"
          autoFocus
          inputMode={useBackupCode ? "text" : "numeric"}
          isRequired
          key={useBackupCode ? "backup" : "totp"}
          label={useBackupCode ? "Backup code" : "Authentication code"}
          name="code"
          placeholder={useBackupCode ? "xxxxx-xxxxx" : "123456"}
        />
        <CheckboxField
          description="Skip this step on this browser for 30 days."
          label="Trust this device"
          name="trustDevice"
        />
        <FormActions
          className="w-full"
          submitClassName="w-full"
          submitLabel="Verify and log in"
          submittingLabel="Verifying..."
        />
      </FormLayout>
      <div className="flex flex-col items-center gap-1">
        <Button
          onClick={() => {
            setUseBackupCode((current) => !current);
            setFormError(null);
            form.reset();
          }}
          type="button"
          variant="link"
        >
          {useBackupCode
            ? "Use your authenticator app"
            : "Use a backup code instead"}
        </Button>
        <Button onClick={onCancel} type="button" variant="link">
          Back to log in
        </Button>
      </div>
    </div>
  );
}
