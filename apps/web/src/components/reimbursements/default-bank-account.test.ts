import { describe, expect, it } from "bun:test";

import {
  bankAccountFormFields,
  bankAccountOptionLabel,
  defaultBankAccountFor,
  isSameBankAccount,
  shouldApplyDefaultBankAccount,
} from "./default-bank-account";

const seed = {
  accountName: "Test Savings",
  accountNumberLast4: "7890",
  id: "acct-seed",
  ifscCode: "TEST0000001",
  isDefault: false,
  upiIdMasked: null,
};
const second = {
  accountName: "Test Savings",
  accountNumberLast4: "6454",
  id: "acct-second",
  ifscCode: "TEST0000002",
  isDefault: true,
  upiIdMasked: null,
};

describe("defaultBankAccountFor", () => {
  it("prefers the account marked default", () => {
    expect(defaultBankAccountFor([seed, second])).toBe(second);
  });

  it("falls back to the first account", () => {
    expect(defaultBankAccountFor([seed, { ...second, isDefault: false }])).toBe(
      seed
    );
  });

  it("is undefined while no accounts have synced", () => {
    expect(defaultBankAccountFor([])).toBeUndefined();
  });
});

describe("shouldApplyDefaultBankAccount", () => {
  const apply = (
    currentId: string | undefined,
    options: Partial<{
      defaultAccount: typeof second | undefined;
      enabled: boolean;
      pickedByUser: boolean;
    }> = {}
  ) =>
    shouldApplyDefaultBankAccount({
      currentId,
      defaultAccount: second,
      enabled: true,
      pickedByUser: false,
      ...options,
    });

  it("fills an empty payee once the accounts arrive", () => {
    expect(apply("")).toBe(true);
  });

  it("replaces a stale default the form filled in itself", () => {
    expect(apply(seed.id)).toBe(true);
  });

  it("leaves the payee alone when it already is the default", () => {
    expect(apply(second.id)).toBe(false);
  });

  it("never overrides an account the person picked", () => {
    expect(apply(seed.id, { pickedByUser: true })).toBe(false);
  });

  it("does nothing for edits or prefilled bank details", () => {
    expect(apply(seed.id, { enabled: false })).toBe(false);
  });

  it("waits until there is a default to apply", () => {
    expect(apply("", { defaultAccount: undefined })).toBe(false);
  });
});

describe("bankAccountOptionLabel", () => {
  it("masks a bank account number", () => {
    expect(bankAccountOptionLabel(seed)).toBe("Test Savings (•••• 7890)");
  });

  it("shows the masked UPI ID, after the bank account when both", () => {
    expect(
      bankAccountOptionLabel({
        accountName: "Priya",
        accountNumberLast4: null,
        ifscCode: null,
        upiIdMasked: "pr•••@okhdfc",
      })
    ).toBe("Priya (UPI pr•••@okhdfc)");
    expect(
      bankAccountOptionLabel({ ...seed, upiIdMasked: "pr•••@okhdfc" })
    ).toBe("Test Savings (•••• 7890 · UPI pr•••@okhdfc)");
  });
});

describe("isSameBankAccount", () => {
  it("matches a picked account by ID", () => {
    expect(isSameBankAccount(seed, { bankAccountId: seed.id })).toBe(true);
    expect(
      isSameBankAccount(seed, {
        ...bankAccountFormFields(seed),
        bankAccountId: second.id,
      })
    ).toBe(false);
  });

  it("matches a stored payee by what is visible of it", () => {
    const stored = { ...bankAccountFormFields(seed), bankAccountId: "" };
    expect(isSameBankAccount(seed, stored)).toBe(true);
    expect(isSameBankAccount(second, stored)).toBe(false);
  });
});
