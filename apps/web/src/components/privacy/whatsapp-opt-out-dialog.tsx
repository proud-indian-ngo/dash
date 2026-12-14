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
      description={
        <>
          <p>
            All of Proud Indian's communication with volunteers happens on
            WhatsApp, including event details, last-minute changes and team
            updates. Being in these groups is important for every volunteer.
          </p>

          <p className="mt-1">
            If you opt out, you will be removed from all the Whatsapp group even
            if you are a part of group(s) currently?
          </p>
        </>
      }
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      open={open}
      title="Stay out of WhatsApp groups?"
    />
  );
}
