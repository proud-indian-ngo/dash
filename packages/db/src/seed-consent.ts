import { needsConsent } from "@pi-dash/shared/consent";

import { loadConsentState, recordConsents } from "./queries/consent";

/**
 * Seeded people have agreed to the notice in force, so they land on the
 * dashboard instead of the consent page. WhatsApp groups stay on, as they
 * were before consent was asked for.
 */
export async function ensureCurrentConsent(userId: string): Promise<void> {
  if (!needsConsent(await loadConsentState(userId))) {
    return;
  }
  await recordConsents({
    answers: {
      account: true,
      age_18_plus: true,
      analytics: false,
      photos: false,
      whatsapp_groups: true,
    },
    channel: "sign_up",
    userId,
  });
}
