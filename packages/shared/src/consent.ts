import z from "zod";

import { MIN_VOLUNTEER_AGE } from "./volunteer-age";

/**
 * Volunteer notice and consent under the DPDP Act (sections 5 and 6, Rule 3).
 * Changing what the notice says means bumping the version, and each record
 * names the version that person saw. Set the changed purposes' entries in
 * PURPOSE_NOTICE_VERSIONS to the new version: only those are asked again.
 */
export const CONSENT_NOTICE_VERSION = "2026-12-02";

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

/** The notice version in which each purpose's wording last changed. */
export const PURPOSE_NOTICE_VERSIONS: Record<ConsentPurpose, string> = {
  account: "2026-12-01",
  age_18_plus: "2026-12-01",
  analytics: "2026-12-02",
  photos: "2026-12-01",
  whatsapp_groups: "2026-12-01",
};

/** Whether an answer was given to the purpose's current wording. Versions are dates, so they compare as strings. */
export function isCurrentAnswer(
  purpose: ConsentPurpose,
  noticeVersion: string
): boolean {
  return noticeVersion >= PURPOSE_NOTICE_VERSIONS[purpose];
}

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
      "Share the pages you visit, and where you click and scroll on them, with our analytics provider, PostHog, in the US, so we can improve the dashboard.",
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

/**
 * Pressing the agree button gives the account consent and the 18+
 * declaration (a clear affirmative action, s.6(1)); this line sits beside it.
 */
export const AGREEMENT_STATEMENT = `By agreeing, you confirm you're ${MIN_VOLUNTEER_AGE} or older and agree to Proud Indian using your details to run your volunteer account, as described above.`;

/**
 * A person's latest answer for each purpose. A missing purpose was never
 * asked, or was answered against wording that has since changed.
 */
export type ConsentState = Partial<
  Record<ConsentPurpose, { granted: boolean; noticeVersion: string }>
>;

/** Whether the person still has to agree to the notice in force. */
export function needsConsent(state: ConsentState): boolean {
  return !state.account?.granted;
}

/**
 * The answers the sign-up form sends: the account consent, which is required,
 * and WhatsApp groups. Analytics and photos are asked where they come up.
 */
export const signUpConsentsSchema = z.object({
  account: z.literal(true),
  whatsapp_groups: z.boolean(),
});

export const CONSENT_REQUIRED_MESSAGE =
  "Agree to how Proud Indian uses your details to create an account";
