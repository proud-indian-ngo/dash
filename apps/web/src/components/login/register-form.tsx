import {
  ACCOUNT_CONSENT_LABEL,
  CONSENT_REQUIRED_MESSAGE,
  OPTIONAL_CONSENT_LABELS,
  optionalConsentPurposes,
} from "@pi-dash/shared/consent";
import { formatEventRedirect } from "@pi-dash/shared/event-redirect";
import { TURNSTILE_ACTIONS } from "@pi-dash/shared/turnstile";
import {
  MIN_VOLUNTEER_AGE,
  MIN_VOLUNTEER_AGE_MESSAGE,
} from "@pi-dash/shared/volunteer-age";
import { useForm } from "@tanstack/react-form";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { log } from "evlog";
import { isValidPhoneNumber } from "libphonenumber-js";
import { toast } from "sonner";
import z from "zod";

import { CheckboxField } from "@/components/form/checkbox-field";
import { FormActions } from "@/components/form/form-actions";
import { FormLayout } from "@/components/form/form-layout";
import { InputField } from "@/components/form/input-field";
import { PhoneField } from "@/components/form/phone-field-lazy";
import { ConsentNotice } from "@/components/privacy/consent-notice";
import { useTurnstile } from "@/hooks/use-turnstile";
import { authClient } from "@/lib/auth-client";
import { registerLinkEventRedirect } from "@/lib/auth-route-policy";

const registerFields = {
  accountConsent: z.literal(true, { error: CONSENT_REQUIRED_MESSAGE }),
  analytics: z.boolean(),
  confirmPassword: z.string().min(8, "Password must be at least 8 characters"),
  email: z.email("Invalid email address"),
  // A declaration, sent so the server can refuse sign-ups without it; never
  // stored.
  isAdult: z.literal(true, { error: MIN_VOLUNTEER_AGE_MESSAGE }),
  name: z.string().min(2, "Name must be at least 2 characters"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z
    .string()
    .min(1, "Phone number is required")
    .refine((v) => isValidPhoneNumber(v), "Invalid phone number"),
  photos: z.boolean(),
  whatsapp_groups: z.boolean(),
};

const registerSchema = z
  .object(registerFields)
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export function RegisterForm() {
  const navigate = useNavigate({ from: "/register" });
  const search = useSearch({ from: "/_auth/register" });
  const { eventId, group, sig } = search;
  // Website sign-up links: the verification link files the interest request
  // and login lands on the event page (see auth-route-policy).
  const eventRedirect = registerLinkEventRedirect(search);
  const redirect = eventRedirect
    ? formatEventRedirect(eventRedirect)
    : undefined;
  const turnstile = useTurnstile(TURNSTILE_ACTIONS["/sign-up/email"]);

  const form = useForm({
    // Every consent starts off: only a switch the person turns on counts.
    defaultValues: {
      accountConsent: false as boolean,
      analytics: false,
      confirmPassword: "",
      email: "",
      isAdult: false as boolean,
      name: "",
      password: "",
      phone: "",
      photos: false,
      whatsapp_groups: false,
    },
    onSubmit: async ({ value }) => {
      const { error } = await authClient.signUp.email(
        {
          email: value.email,
          name: value.name,
          password: value.password,
          phone: value.phone,
          // Read by the sign-up hooks in @pi-dash/auth; not user fields, so
          // the client's types don't know them.
          ...{
            consents: {
              account: value.accountConsent,
              analytics: value.analytics,
              photos: value.photos,
              whatsapp_groups: value.whatsapp_groups,
            },
            isAdult: value.isAdult,
          },
          ...(group ? { registrationGroup: group } : {}),
          ...(eventId && sig
            ? {
                query: { eventId },
                registerEventId: eventId,
                registerEventSig: sig,
              }
            : {}),
          ...(redirect ? { callbackURL: redirect } : {}),
        },
        {
          headers: {
            ...turnstile.takeHeaders(),
            ...(eventId && sig
              ? { "x-register-event-id": eventId, "x-register-event-sig": sig }
              : {}),
          },
        }
      );
      if (error) {
        log.error({
          action: "signUp",
          component: "RegisterForm",
          email: value.email,
          error: error.message || error.statusText,
        });
        toast.error(error.message || error.statusText);
        return;
      }
      toast.success(
        "Registration successful. Please check your email to verify your account."
      );
      navigate({ search: { redirect }, to: "/login" });
    },
    validators: {
      onChange: registerSchema,
      onSubmit: registerSchema,
    },
  });

  return (
    <div
      className="flex flex-col gap-6"
      data-register-event-id={eventId ?? ""}
      data-register-group={group ?? ""}
    >
      <div className="space-y-2">
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          Create your account
        </h2>
        <p className="text-muted-foreground text-sm">
          Enter your details below to create your account.
        </p>
      </div>
      <FormLayout className="space-y-4" form={form}>
        <InputField
          autoComplete="name"
          isRequired
          label="Name"
          name="name"
          placeholder="Your full name"
        />
        <InputField
          autoComplete="email"
          isRequired
          label="Email"
          name="email"
          placeholder="you@example.com"
          type="email"
        />
        <InputField
          autoComplete="new-password"
          isRequired
          label="Password"
          name="password"
          placeholder="Create a password"
          type="password"
        />
        <InputField
          autoComplete="new-password"
          isRequired
          label="Confirm password"
          name="confirmPassword"
          placeholder="Confirm your password"
          type="password"
        />
        <PhoneField
          defaultCountry="IN"
          isRequired
          label="Phone"
          name="phone"
          placeholder="Your phone number"
        />
        <CheckboxField
          description={`Proud Indian volunteers must be ${MIN_VOLUNTEER_AGE} or older.`}
          isRequired
          label={`I'm ${MIN_VOLUNTEER_AGE} or older`}
          name="isAdult"
        />
        <ConsentNotice />
        <CheckboxField
          isRequired
          label={ACCOUNT_CONSENT_LABEL}
          name="accountConsent"
        />
        {optionalConsentPurposes.map((purpose) => (
          <CheckboxField
            description={OPTIONAL_CONSENT_LABELS[purpose].description}
            key={purpose}
            label={`${OPTIONAL_CONSENT_LABELS[purpose].label} (optional)`}
            name={purpose}
          />
        ))}
        {turnstile.widget}
        <FormActions
          className="w-full"
          form={form}
          submitClassName="w-full"
          submitLabel="Register"
          submittingLabel="Registering..."
        />
      </FormLayout>
      <p className="text-muted-foreground text-center text-sm">
        Already have an account?{" "}
        <Link
          className="text-foreground hover:underline"
          search={{ redirect }}
          to="/login"
        >
          Log in
        </Link>
      </p>
    </div>
  );
}
