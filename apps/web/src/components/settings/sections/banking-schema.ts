import { refinePayoutAccount } from "@pi-dash/shared/payout-account";
import z from "zod";

export { IFSC_PATTERN } from "@pi-dash/shared/payout-account";

const bankAccountFields = z.object({
  accountName: z.string(),
  accountNumber: z.string(),
  ifscCode: z.string(),
  upiId: z.string(),
});

export type BankAccountFormValues = z.infer<typeof bankAccountFields>;

/**
 * Bank details, a UPI ID or number, or both, with the same rules the server
 * applies. Saved numbers sync only masked, so the server alone refuses one
 * already saved.
 */
export const bankAccountSchema =
  bankAccountFields.superRefine(refinePayoutAccount);
