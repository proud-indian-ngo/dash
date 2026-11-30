import { ChartLineData01Icon, Image01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { OPTIONAL_CONSENT_LABELS } from "@pi-dash/shared/consent";
import { useRouter } from "@tanstack/react-router";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";

import { setConsentFn } from "@/functions/consent";
import { invalidateAuthCache } from "@/lib/auth-cache";
import { loadPostHogAfterLoad } from "@/lib/load-posthog";

const QUESTIONS = {
  analytics: {
    icon: ChartLineData01Icon,
    name: "Usage statistics",
    no: "Don't share",
    yes: "Share usage",
  },
  photos: {
    icon: Image01Icon,
    name: "Photos at events",
    no: "Don't use photos",
    yes: "Use photos",
  },
} as const;

/**
 * Asks once for an optional consent where it comes up, not at sign-up:
 * analytics on the dashboard, photos on an event the person has joined.
 * The parent shows it only while the purpose is unanswered; Settings >
 * Privacy changes the answer later.
 */
export function ConsentQuestion({
  purpose,
}: {
  purpose: keyof typeof QUESTIONS;
}) {
  const router = useRouter();
  const [answered, setAnswered] = useState(false);
  const [saving, setSaving] = useState(false);

  if (answered) {
    return null;
  }

  const question = QUESTIONS[purpose];
  const label = OPTIONAL_CONSENT_LABELS[purpose];

  const answer = async (granted: boolean) => {
    setSaving(true);
    try {
      await setConsentFn({ data: { granted, purpose } });
    } catch (error) {
      setSaving(false);
      log.error({
        action: "answerConsentQuestion",
        component: "ConsentQuestion",
        error: error instanceof Error ? error.message : String(error),
        purpose,
      });
      toast.error("Couldn't save that. Try again.");
      return;
    }
    setAnswered(true);
    // The layout's route context says whether a purpose was asked; refresh
    // it so another page doesn't ask again.
    invalidateAuthCache();
    router.invalidate().catch(() => {
      // Non-critical: the next page load refreshes it.
    });
    if (purpose === "analytics") {
      loadPostHogAfterLoad()
        .then(({ setAnalyticsConsent }) => setAnalyticsConsent(granted))
        .catch(() => {
          // Non-critical: the next page load applies it.
        });
    }
  };

  return (
    <aside
      aria-label={question.name}
      className="bg-info/10 text-info-foreground dark:bg-info/14 flex flex-col gap-2 rounded-lg px-3 py-2 text-sm sm:flex-row sm:items-center"
    >
      <HugeiconsIcon
        aria-hidden="true"
        className="hidden size-4 shrink-0 sm:block"
        icon={question.icon}
        strokeWidth={2}
      />
      <p className="flex-1 text-pretty">
        <span className="font-medium">{label.label}?</span> {label.description}{" "}
        You can change this in Settings.
      </p>
      <div className="flex shrink-0 gap-2">
        <Button
          disabled={saving}
          onClick={() => answer(false)}
          size="sm"
          variant="ghost"
        >
          {question.no}
        </Button>
        <Button disabled={saving} onClick={() => answer(true)} size="sm">
          {question.yes}
        </Button>
      </div>
    </aside>
  );
}
