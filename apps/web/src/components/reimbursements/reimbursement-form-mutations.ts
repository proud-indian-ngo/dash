import { mutators } from "@pi-dash/zero/mutators";
import type { useZero } from "@rocicorp/zero/react";

import { chargedToPayload } from "@/components/expenses/charged-to-schema";
import { toLineItemsPayload } from "@/lib/form-schemas";
import { localDateToEpoch } from "@/lib/local-date";

import type { RequestFormValues } from "./form/reimbursement-form.schema";

function requireDate(value: Date | undefined, field: string): number {
  if (!value) {
    throw new Error(`${field} is required`);
  }
  return localDateToEpoch(value);
}

export function buildMutation(
  zero: ReturnType<typeof useZero>,
  value: RequestFormValues,
  entityId: string,
  existingId: string | undefined,
  voucherLimitPaise: number,
  /** Set when finance raises a new reimbursement for someone else. */
  claimantUserId?: string,
  /**
   * Whether to send the picked saved account, by ID, for the server to copy
   * as the payee. A new request always sends it. An edit sends it only when
   * someone picked an account in the form (the claimant, or a
   * `requests.edit_all_statuses` holder correcting the payee), so an edit
   * that doesn't touch the payee keeps it.
   */
  sendPayee = true
) {
  // Only reimbursements carry cash vouchers.
  const lineItems = toLineItemsPayload(
    value.lineItems,
    value.type === "reimbursement" ? voucherLimitPaise : undefined
  );
  const { attachments } = value;
  const id = existingId ?? entityId;

  const basePayload = {
    attachments,
    claimantBankAccountId: sendPayee
      ? value.bankAccountId || undefined
      : undefined,
    // On an event the request takes the event's city, so none is sent.
    costCentreId:
      value.type === "reimbursement" && value.chargedTo === "event"
        ? undefined
        : value.costCentreId || undefined,
    id,
    lineItems,
    title: value.title,
  };

  if (value.type === "reimbursement") {
    const reimbPayload = {
      ...basePayload,
      expenseDate: requireDate(value.expenseDate, "expenseDate"),
      ...chargedToPayload(value),
    };
    if (existingId) {
      return zero.mutate(mutators.reimbursement.update(reimbPayload));
    }
    return zero.mutate(
      mutators.reimbursement.create(
        claimantUserId ? { ...reimbPayload, claimantUserId } : reimbPayload
      )
    );
  }

  return existingId
    ? zero.mutate(mutators.advancePayment.update(basePayload))
    : zero.mutate(mutators.advancePayment.create(basePayload));
}
