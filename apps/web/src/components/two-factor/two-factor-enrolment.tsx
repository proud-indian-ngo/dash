import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { useForm } from "@tanstack/react-form";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { authClient } from "@/lib/auth-client";

const passwordSchema = z.object({
  password: z.string().min(1, "Enter your password"),
});

const codeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code"),
});

interface Setup {
  backupCodes: string[];
  totpURI: string;
}

/** The base32 key inside an `otpauth://` URI, in groups of four. */
function manualKey(totpURI: string): string {
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

function PasswordStep({
  onCancel,
  onReady,
}: {
  onCancel?: () => void;
  onReady: (setup: Setup) => void;
}) {
  const form = useForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) => {
      const { data, error } = await authClient.twoFactor.enable({
        password: value.password,
      });
      if (error || !data || !("totpURI" in data) || !data.totpURI) {
        toast.error(error?.message ?? "Couldn't start setup. Try again.");
        return;
      }
      onReady({ backupCodes: data.backupCodes ?? [], totpURI: data.totpURI });
    },
    validators: { onChange: passwordSchema, onSubmit: passwordSchema },
  });

  return (
    <FormLayout className="flex flex-col gap-4" form={form}>
      <InputField
        autoComplete="current-password"
        isRequired
        label="Password"
        name="password"
        type="password"
      />
      <FormActions
        onCancel={onCancel}
        submitLabel="Continue"
        submittingLabel="Checking..."
      />
    </FormLayout>
  );
}

function VerifyStep({
  onCancel,
  onVerified,
  totpURI,
}: {
  onCancel?: () => void;
  onVerified: () => void;
  totpURI: string;
}) {
  const form = useForm({
    defaultValues: { code: "" },
    onSubmit: async ({ value }) => {
      const { error } = await authClient.twoFactor.verifyTotp({
        code: value.code.trim(),
      });
      if (error) {
        toast.error(
          error.message ?? "That code didn't work. Check it and try again."
        );
        return;
      }
      onVerified();
    },
    validators: { onChange: codeSchema, onSubmit: codeSchema },
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Scan this QR code with an authenticator app, such as Google
        Authenticator, Microsoft Authenticator or 1Password.
      </p>
      <QRCodeSVG
        aria-label="Authenticator QR code"
        className="rounded-md border"
        marginSize={4}
        role="img"
        size={176}
        title="Authenticator QR code"
        value={totpURI}
      />
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground text-sm">
          Can't scan it? Enter this key in the app instead.
        </p>
        <code
          className="bg-muted w-fit rounded-md px-2 py-1 font-mono text-sm break-all"
          data-testid="two-factor-manual-key"
        >
          {manualKey(totpURI)}
        </code>
      </div>
      <FormLayout className="flex flex-col gap-4" form={form}>
        <InputField
          autoComplete="one-time-code"
          inputMode="numeric"
          isRequired
          label="6-digit code from the app"
          name="code"
          placeholder="123456"
        />
        <FormActions
          onCancel={onCancel}
          submitLabel="Turn on two-factor"
          submittingLabel="Verifying..."
        />
      </FormLayout>
    </div>
  );
}

function BackupCodesStep({
  codes,
  onDone,
}: {
  codes: string[];
  onDone: () => void;
}) {
  const handleCopy = useEventCallback(async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      toast.success("Backup codes copied");
    } catch {
      toast.error("Couldn't copy. Select the codes and copy them manually.");
    }
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm" role="alert">
        Two-factor authentication is on. Save these backup codes somewhere safe:
        each one logs you in once if you lose your phone, and they won't be
        shown again.
      </p>
      <ul
        aria-label="Backup codes"
        className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg border px-4 py-3 font-mono text-sm"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={handleCopy} type="button" variant="outline">
          Copy codes
        </Button>
        <Button onClick={onDone} type="button">
          I've saved my codes
        </Button>
      </div>
    </div>
  );
}

/**
 * Turns on authenticator-app two-factor: password, then the QR code and a
 * code from the app, then the backup codes, shown once.
 */
export function TwoFactorEnrolment({
  onCancel,
  onDone,
}: {
  onCancel?: () => void;
  onDone: () => void;
}) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [verified, setVerified] = useState(false);

  if (!setup) {
    return <PasswordStep onCancel={onCancel} onReady={setSetup} />;
  }
  if (!verified) {
    return (
      <VerifyStep
        onCancel={onCancel}
        onVerified={() => setVerified(true)}
        totpURI={setup.totpURI}
      />
    );
  }
  return <BackupCodesStep codes={setup.backupCodes} onDone={onDone} />;
}
