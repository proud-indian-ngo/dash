import { Button } from "@pi-dash/design-system/components/ui/button";
import { env } from "@pi-dash/env/web";
import {
  ACCOUNT_CONSENT_LABEL,
  OPTIONAL_CONSENT_LABELS,
  optionalConsentPurposes,
} from "@pi-dash/shared/consent";
import { MIN_VOLUNTEER_AGE } from "@pi-dash/shared/volunteer-age";
import type { Zero } from "@rocicorp/zero";
import { ZeroContext, useZero } from "@rocicorp/zero/react";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import * as z from "zod";

import { CheckboxField } from "@/components/form/checkbox-field";
import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { SelectField, type SelectOption } from "@/components/form/select-field";
import { Loader } from "@/components/loader";
import { ConsentNotice } from "@/components/privacy/consent-notice";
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

const answerSchema = z.enum(["yes", "no"], { error: "Choose yes or no" });

const consentSchema = z.object({
  accountConsent: z.literal(true, {
    error: "Agree to keep using the dashboard",
  }),
  analytics: answerSchema,
  isAdult: z.literal(true, {
    error: `Volunteers must be ${MIN_VOLUNTEER_AGE} or older`,
  }),
  photos: answerSchema,
  whatsapp_groups: answerSchema,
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

  const form = useForm({
    // No answer is chosen for anyone: each one has to be picked.
    defaultValues: {
      accountConsent: false as boolean,
      analytics: "" as "" | "yes" | "no",
      isAdult: false as boolean,
      photos: "" as "" | "yes" | "no",
      whatsapp_groups: "" as "" | "yes" | "no",
    },
    onSubmit: async ({ value }) => {
      try {
        await agreeToNoticeFn({
          data: {
            account: true,
            age_18_plus: true,
            analytics: value.analytics === "yes",
            photos: value.photos === "yes",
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
            why, and to record your choices. You can change the optional ones
            any time in Settings.
          </p>
        </div>
        <ConsentNotice />
        <FormLayout className="flex flex-col gap-4" form={form}>
          <CheckboxField
            isRequired
            label={`I'm ${MIN_VOLUNTEER_AGE} or older`}
            name="isAdult"
          />
          <CheckboxField
            isRequired
            label={ACCOUNT_CONSENT_LABEL}
            name="accountConsent"
          />
          {optionalConsentPurposes.map((purpose) => (
            <SelectField
              description={OPTIONAL_CONSENT_LABELS[purpose].description}
              isRequired
              key={purpose}
              label={OPTIONAL_CONSENT_LABELS[purpose].label}
              name={purpose}
              options={YES_NO}
              placeholder="Choose"
            />
          ))}
          <FormActions
            className="w-full"
            submitClassName="w-full"
            submitLabel="Continue"
            submittingLabel="Saving..."
          />
        </FormLayout>
        <Button onClick={() => signOut(zero)} type="button" variant="link">
          Log out
        </Button>
      </div>
    </StandalonePage>
  );
}
