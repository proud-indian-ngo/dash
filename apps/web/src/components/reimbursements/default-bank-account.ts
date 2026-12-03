import { maskedAccountNumber } from "@pi-dash/shared/payout-account";

interface BankAccountLike {
  accountName: string;
  /** Null for a UPI-only entry, or a number too short to show a tail. */
  accountNumberLast4: string | null;
  id: string;
  /** Present exactly when the entry has bank details. */
  ifscCode: string | null;
  isDefault: boolean | null;
  upiIdMasked: string | null;
}

/** The payee as the request form holds it: missing parts as "". */
interface PayeeFormFields {
  bankAccountId?: string;
  bankAccountIfscCode?: string;
  bankAccountName?: string;
  bankAccountNumberLast4?: string;
  bankAccountUpiIdMasked?: string;
}

/** The request form's payee for a saved account: missing parts as "". */
export function bankAccountFormFields(account: BankAccountLike) {
  return {
    bankAccountId: account.id,
    bankAccountIfscCode: account.ifscCode ?? "",
    bankAccountName: account.accountName,
    bankAccountNumberLast4: account.accountNumberLast4 ?? "",
    bankAccountUpiIdMasked: account.upiIdMasked ?? "",
  };
}

/**
 * Whether the form's payee is this saved account: by ID once one is picked;
 * otherwise (an edit showing the stored payee) by what is visible of it, the
 * name, IFSC, last four and masked UPI ID.
 */
export function isSameBankAccount(
  account: BankAccountLike,
  current: PayeeFormFields
): boolean {
  if (current.bankAccountId) {
    return account.id === current.bankAccountId;
  }
  const fields = bankAccountFormFields(account);
  return (
    fields.bankAccountName === (current.bankAccountName ?? "") &&
    fields.bankAccountIfscCode === (current.bankAccountIfscCode ?? "") &&
    fields.bankAccountNumberLast4 === (current.bankAccountNumberLast4 ?? "") &&
    fields.bankAccountUpiIdMasked === (current.bankAccountUpiIdMasked ?? "")
  );
}

/** The account a new request is paid to unless someone picks another. */
export function defaultBankAccountFor<T extends BankAccountLike>(
  accounts: readonly T[]
): T | undefined {
  return accounts.find((account) => account.isDefault) ?? accounts[0];
}

/**
 * Whether a new request should switch its payee to the current default.
 * Accounts sync in after the form mounts, and the default can change while
 * it is open, so the default is applied whenever the form holds another
 * account, until the person picks one themselves.
 */
export function shouldApplyDefaultBankAccount({
  currentId,
  defaultAccount,
  enabled,
  pickedByUser,
}: {
  currentId: string | undefined;
  defaultAccount: BankAccountLike | undefined;
  enabled: boolean;
  pickedByUser: boolean;
}): boolean {
  if (!(enabled && defaultAccount) || pickedByUser) {
    return false;
  }
  return defaultAccount.id !== currentId;
}

/**
 * A saved account in a picker: the last four digits of the bank account and
 * the masked UPI ID or number.
 */
export function bankAccountOptionLabel(account: {
  accountName: string;
  accountNumberLast4: string | null;
  ifscCode: string | null;
  upiIdMasked: string | null;
}): string {
  const parts = [
    account.ifscCode ? maskedAccountNumber(account.accountNumberLast4) : null,
    account.upiIdMasked ? `UPI ${account.upiIdMasked}` : null,
  ].filter(Boolean);
  return `${account.accountName} (${parts.join(" · ")})`;
}
