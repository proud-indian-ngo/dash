import { Button } from "@pi-dash/design-system/components/ui/button";
import { env } from "@pi-dash/env/web";
import {
  AGREEMENT_STATEMENT,
  OPTIONAL_CONSENT_LABELS,
} from "@pi-dash/shared/consent";
import type { Zero } from "@rocicorp/zero";
import { ZeroContext, useZero } from "@rocicorp/zero/react";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";
import * as z from "zod";

import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { SelectField, type SelectOption } from "@/components/form/select-field";
import { Loader } from "@/components/loader";
import { ConsentNotice } from "@/components/privacy/consent-notice";
import { WhatsappOptOutDialog } from "@/components/privacy/whatsapp-opt-out-dialog";
import { StandalonePage } from "@/components/shared/not-found-state";
import { ZeroConnectionMonitor } from "@/components/zero-connection-monitor";
import { ZeroInit } from "@/components/zero-init";
import { agreeToNoticeFn } from "@/functions/consent";
import { getCachedAuth, invalidateAuthCache } from "@/lib/auth-cache";
import { signOut } from "@/lib/sign-out";

// Outside the app layout, so its guard (which sends people here) never runs.
// biome-ignore assist/source/useSortedKeys: TanStack Router option order preserves route type inference.
export const Route = createFileRoute("/privacy-consent")({
  validateSearch: z.object({ redirect: z.string().optional() }),
  beforeLoad: async ({ location }) => {
    const { permissions, session } = await getCachedAuth();
    if (!session) {
      throw redirect({ search: { redirect: location.href }, to: "/login" });
    }
    return { permissions, session };
  },
  head: () => ({
    meta: [{ title: `Your data | ${env.VITE_APP_NAME}` }],
  }),
  component: PrivacyConsentRoute,
});

const YES_NO: SelectOption[] = [
  { label: "Yes", value: "yes" },
  { label: "No", value: "no" },
];

const consentSchema = z.object({
  whatsapp_groups: z.enum(["yes", "no"], { error: "Choose yes or no" }),
});

function PrivacyConsentRoute() {
  const { permissions, session } = Route.useRouteContext();
  const [zero, setZero] = useState<Zero>();

  // Zero runs here only so logging out clears this browser's synced data.
  return (
    <ZeroContext value={zero}>
      <ZeroInit
        onReady={setZero}
        permissions={permissions}
        role={session.user.role}
        userId={session.user.id}
      >
        {null}
      </ZeroInit>
      {zero ? (
        <PrivacyConsentPage />
      ) : (
        <StandalonePage>
          <Loader />
        </StandalonePage>
      )}
    </ZeroContext>
  );
}

function PrivacyConsentPage() {
  const zero = useZero();
  const navigate = useNavigate();
  const { redirect: target } = Route.useSearch();
  const [confirmingNo, setConfirmingNo] = useState(false);
  const noConfirmed = useRef(false);

  const form = useForm({
    // No answer is chosen for anyone: it has to be picked.
    defaultValues: { whatsapp_groups: "" as "" | "yes" | "no" },
    onSubmit: async ({ value }) => {
      if (value.whatsapp_groups === "no" && !noConfirmed.current) {
        setConfirmingNo(true);
        return;
      }
      try {
        await agreeToNoticeFn({
          // Pressing "Agree and continue" beside the agreement statement
          // gives the account consent and the 18+ declaration.
          data: {
            account: true,
            age_18_plus: true,
            whatsapp_groups: value.whatsapp_groups === "yes",
          },
        });
      } catch {
        toast.error("Couldn't save your answers. Try again.");
        return;
      }
      // The layout reads the gate from the cached session, so drop it first.
      invalidateAuthCache();
      navigate({
        href:
          target?.startsWith("/") && !target.startsWith("//") ? target : "/",
        replace: true,
      });
    },
    validators: { onChange: consentSchema, onSubmit: consentSchema },
  });

  return (
    <StandalonePage>
      <ZeroConnectionMonitor />
      {/* Phones top-align it, as the sign-in pages do. */}
      <div className="flex w-full max-w-md flex-col gap-6 self-start pt-6 md:self-auto md:pt-0">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-semibold">
            How Proud Indian uses your data
          </h1>
          <p className="text-muted-foreground text-sm">
            India's data protection law asks us to tell you what we keep and
            why, and to record your agreement. You can change your choices any
            time in Settings.
          </p>
        </div>
        <ConsentNotice />
        <FormLayout className="flex flex-col gap-4" form={form}>
          <SelectField
            description={OPTIONAL_CONSENT_LABELS.whatsapp_groups.description}
            isRequired
            label={OPTIONAL_CONSENT_LABELS.whatsapp_groups.label}
            name="whatsapp_groups"
            options={YES_NO}
            placeholder="Choose"
          />
          <p className="text-muted-foreground text-sm">{AGREEMENT_STATEMENT}</p>
          <FormActions
            className="w-full"
            submitClassName="w-full"
            submitLabel="Agree and continue"
            submittingLabel="Saving..."
          />
        </FormLayout>
        <WhatsappOptOutDialog
          cancelLabel="Go back"
          confirmLabel="Don't add me"
          onConfirm={() => {
            noConfirmed.current = true;
            setConfirmingNo(false);
            form.handleSubmit();
          }}
          onOpenChange={setConfirmingNo}
          open={confirmingNo}
        />
        <Button onClick={() => signOut(zero)} type="button" variant="link">
          Log out
        </Button>
      </div>
    </StandalonePage>
  );
}
