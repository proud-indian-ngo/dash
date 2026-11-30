import { ChartLineData01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { OPTIONAL_CONSENT_LABELS } from "@pi-dash/shared/consent";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";

import { setConsentFn } from "@/functions/consent";
import { invalidateAuthCache } from "@/lib/auth-cache";
import { loadPostHogAfterLoad } from "@/lib/load-posthog";

/**
 * Asks once, on the first dashboard visit, whether to share usage with
 * PostHog: analytics consent is asked where it comes up, not at sign-up.
 * Nothing loads until the answer is yes, and Settings > Privacy changes it.
 */
export function AnalyticsQuestion() {
  const [answered, setAnswered] = useState(false);
  const [saving, setSaving] = useState(false);

  if (answered) {
    return null;
  }

  const answer = async (granted: boolean) => {
    setSaving(true);
    try {
      await setConsentFn({ data: { granted, purpose: "analytics" } });
    } catch (error) {
      setSaving(false);
      log.error({
        action: "answerAnalytics",
        component: "AnalyticsQuestion",
        error: error instanceof Error ? error.message : String(error),
      });
      toast.error("Couldn't save that. Try again.");
      return;
    }
    setAnswered(true);
    // The session carries the answer for the next page load.
    invalidateAuthCache();
    loadPostHogAfterLoad()
      .then(({ setAnalyticsConsent }) => setAnalyticsConsent(granted))
      .catch(() => {
        // Non-critical: the next page load applies it.
      });
  };

  return (
    <aside
      aria-label="Usage statistics"
      className="bg-info/10 text-info-foreground dark:bg-info/14 flex flex-col gap-2 rounded-lg px-3 py-2 text-sm sm:flex-row sm:items-center"
    >
      <HugeiconsIcon
        aria-hidden="true"
        className="hidden size-4 shrink-0 sm:block"
        icon={ChartLineData01Icon}
        strokeWidth={2}
      />
      <p className="flex-1 text-pretty">
        <span className="font-medium">
          {OPTIONAL_CONSENT_LABELS.analytics.label}?
        </span>{" "}
        {OPTIONAL_CONSENT_LABELS.analytics.description} You can change this in
        Settings.
      </p>
      <div className="flex shrink-0 gap-2">
        <Button
          disabled={saving}
          onClick={() => answer(false)}
          size="sm"
          variant="ghost"
        >
          Don't share
        </Button>
        <Button disabled={saving} onClick={() => answer(true)} size="sm">
          Share usage
        </Button>
      </div>
    </aside>
  );
}
