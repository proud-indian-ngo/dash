import type { Nominee } from "@pi-dash/db/queries/nominee";
import { Label } from "@pi-dash/design-system/components/ui/label";
import { Switch } from "@pi-dash/design-system/components/ui/switch";
import {
  type ConsentState,
  OPTIONAL_CONSENT_LABELS,
  type OptionalConsentPurpose,
  optionalConsentPurposes,
} from "@pi-dash/shared/consent";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";

import { ConsentNotice } from "@/components/privacy/consent-notice";
import { DeleteMyAccount } from "@/components/privacy/delete-my-account";
import { DownloadMyData } from "@/components/privacy/download-my-data";
import { NomineeForm } from "@/components/privacy/nominee-form";
import { WhatsappOptOutDialog } from "@/components/privacy/whatsapp-opt-out-dialog";
import { setConsentFn } from "@/functions/consent";
import { invalidateAuthCache } from "@/lib/auth-cache";
import { loadPostHogAfterLoad } from "@/lib/load-posthog";

/** Withdrawing is as easy as giving (DPDP s.6(4)): one switch each. */
export function PrivacySection({
  consents,
  nominee,
}: {
  consents: ConsentState;
  nominee: Nominee | null;
}) {
  const [granted, setGranted] = useState(() =>
    Object.fromEntries(
      optionalConsentPurposes.map((purpose) => [
        purpose,
        consents[purpose]?.granted === true,
      ])
    )
  );
  const [saving, setSaving] = useState<OptionalConsentPurpose>();
  const [confirmingWhatsappOff, setConfirmingWhatsappOff] = useState(false);

  const toggle = async (purpose: OptionalConsentPurpose, next: boolean) => {
    setSaving(purpose);
    setGranted((current) => ({ ...current, [purpose]: next }));
    try {
      await setConsentFn({ data: { granted: next, purpose } });
      // The session carries what depends on consent, such as analytics.
      invalidateAuthCache();
      if (purpose === "analytics") {
        // Takes effect now, not at the next page load.
        loadPostHogAfterLoad()
          .then(({ setAnalyticsConsent }) => setAnalyticsConsent(next))
          .catch(() => {
            // Non-critical: the next page load applies it.
          });
      }
      toast.success("Your choice is saved");
    } catch (error) {
      setGranted((current) => ({ ...current, [purpose]: !next }));
      log.error({
        action: "setConsent",
        component: "PrivacySection",
        error: error instanceof Error ? error.message : String(error),
        purpose,
      });
      toast.error("Couldn't save that. Try again.");
    }
    setSaving(undefined);
  };

  return (
    <div className="flex flex-col gap-6">
      <ConsentNotice />
      <div className="divide-y border">
        {optionalConsentPurposes.map((purpose) => (
          <div className="flex items-start gap-4 px-4 py-3" key={purpose}>
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor={`consent-${purpose}`}>
                {OPTIONAL_CONSENT_LABELS[purpose].label}
              </Label>
              <p className="text-muted-foreground text-sm">
                {OPTIONAL_CONSENT_LABELS[purpose].description}
              </p>
            </div>
            <Switch
              checked={granted[purpose] === true}
              disabled={saving !== undefined}
              id={`consent-${purpose}`}
              onCheckedChange={(next) => {
                if (purpose === "whatsapp_groups" && !next) {
                  setConfirmingWhatsappOff(true);
                  return;
                }
                toggle(purpose, next);
              }}
            />
          </div>
        ))}
      </div>
      <WhatsappOptOutDialog
        cancelLabel="Stay in groups"
        confirmLabel="Leave groups"
        onConfirm={() => {
          setConfirmingWhatsappOff(false);
          toggle("whatsapp_groups", false);
        }}
        onOpenChange={setConfirmingWhatsappOff}
        open={confirmingWhatsappOff}
      />
      <NomineeForm initial={nominee} />
      <DownloadMyData />
      <DeleteMyAccount />
    </div>
  );
}
