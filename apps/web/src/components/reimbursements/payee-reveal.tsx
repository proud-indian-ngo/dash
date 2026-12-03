import { Copy01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { useEventCallback } from "@pi-dash/design-system/hooks/use-event-callback";
import { revealErrorMessage } from "@pi-dash/shared/encrypted-values";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";

/** A payee's account number and UPI ID in full, from an audited reveal. */
export interface RevealedPayee {
  accountNumber: string | null;
  upiId: string | null;
}

/**
 * Reveal and Hide for a payee's account number and UPI ID, which show
 * masked until then. `reveal` is an audited server function; each press
 * records an entry. The revealed values reset on Hide.
 */
export function usePayeeReveal(
  reveal: () => Promise<RevealedPayee | null>,
  action: string
) {
  const [revealed, setRevealed] = useState<RevealedPayee | null>(null);
  const handleReveal = useEventCallback(async () => {
    await reveal()
      .then((result) =>
        setRevealed(result ?? { accountNumber: null, upiId: null })
      )
      .catch((error: unknown) => {
        log.error({
          action,
          caughtError: error instanceof Error ? error.message : String(error),
          component: "usePayeeReveal",
        });
        toast.error(
          revealErrorMessage(
            error,
            "payment details",
            "Couldn't reveal the payment details"
          )
        );
      });
  });
  const handleHide = useEventCallback(() => setRevealed(null));
  const button = (
    <Button
      onClick={revealed === null ? handleReveal : handleHide}
      size="sm"
      type="button"
      variant="outline"
    >
      {revealed === null ? "Reveal" : "Hide"}
    </Button>
  );
  return { button, revealed };
}

/** Copies a revealed value, for whoever pays. */
export function CopyValueButton({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const handleCopy = useEventCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it manually.");
    }
  });
  return (
    <Button
      aria-label={`Copy ${label}`}
      onClick={handleCopy}
      size="icon-sm"
      type="button"
      variant="ghost"
    >
      <HugeiconsIcon className="size-4" icon={Copy01Icon} strokeWidth={2} />
    </Button>
  );
}
