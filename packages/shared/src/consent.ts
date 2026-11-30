import z from "zod";

/**
 * Volunteer notice and consent under the DPDP Act (sections 5 and 6, Rule 3).
 * Changing what the notice says means bumping the version: everyone is asked
 * to agree again, and each record names the version that person saw.
 */
export const CONSENT_NOTICE_VERSION = "2026-12-01";

export const PRIVACY_POLICY_URL = "https://proudindian.ngo/privacy/";

/** The person who answers data questions (s.8(9), Rule 9). */
export const DATA_PROTECTION_CONTACT = {
  email: "connect@proudindian.ngo",
  name: "Somasundaram A",
  role: "Secretary",
} as const;

export const consentPurposeValues = [
  "account",
  "age_18_plus",
  "whatsapp_groups",
  "analytics",
  "photos",
] as const;
export type ConsentPurpose = (typeof consentPurposeValues)[number];

/** The account and the 18+ declaration are required; these can be refused. */
export const optionalConsentPurposes = [
  "whatsapp_groups",
  "analytics",
  "photos",
] as const satisfies readonly ConsentPurpose[];
export type OptionalConsentPurpose = (typeof optionalConsentPurposes)[number];

export const consentChannelValues = [
  "sign_up",
  "consent_prompt",
  "settings",
] as const;
export type ConsentChannel = (typeof consentChannelValues)[number];

export const OPTIONAL_CONSENT_LABELS: Record<
  OptionalConsentPurpose,
  { description: string; label: string }
> = {
  analytics: {
    description:
      "Share the pages you visit with our analytics provider, PostHog, in the US, so we can improve the dashboard.",
    label: "Help improve the dashboard",
  },
  photos: {
    description:
      "Photos of you taken at events may appear on Proud Indian's website and social media. You can ask us to remove any photo.",
    label: "Use photos of me",
  },
  whatsapp_groups: {
    description:
      "Add me to the WhatsApp groups of my teams and events. Other members of a group can see my phone number.",
    label: "Add me to WhatsApp groups",
  },
};

export const ACCOUNT_CONSENT_LABEL =
  "I agree to Proud Indian using my details to run my volunteer account, as described above";

/** A person's latest answer for each purpose; a missing purpose was never asked. */
export type ConsentState = Partial<
  Record<ConsentPurpose, { granted: boolean; noticeVersion: string }>
>;

/** Whether the person still has to agree to the notice in force. */
export function needsConsent(state: ConsentState): boolean {
  const account = state.account;
  return !(
    account?.granted && account.noticeVersion === CONSENT_NOTICE_VERSION
  );
}

/** The answers the sign-up form sends; the account consent is required. */
export const signUpConsentsSchema = z.object({
  account: z.literal(true),
  analytics: z.boolean(),
  photos: z.boolean(),
  whatsapp_groups: z.boolean(),
});

export const CONSENT_REQUIRED_MESSAGE =
  "Agree to how Proud Indian uses your details to create an account";
