import { ConfirmDialog } from "@/components/shared/confirm-dialog";

/**
 * A second check before someone says no to WhatsApp groups: people pressed
 * no without reading, and volunteering runs through those groups.
 */
export function WhatsappOptOutDialog({
  cancelLabel,
  confirmLabel,
  onConfirm,
  onOpenChange,
  open,
}: {
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  return (
    <ConfirmDialog
      cancelLabel={cancelLabel}
      confirmLabel={confirmLabel}
      description="All of Proud Indian's communication with volunteers happens on WhatsApp: event details, last-minute changes and team updates go to your team and event groups. Being in these groups is important for every volunteer. Without them, you'll miss everything we send."
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      open={open}
      title="Stay out of WhatsApp groups?"
    />
  );
}
