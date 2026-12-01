import { describe, expect, it } from "bun:test";

import type { RequestFormValues } from "./form/reimbursement-form.schema";
import { buildMutation } from "./reimbursement-form-mutations";

describe("buildMutation", () => {
  // Returns the mutate request so the test can read its args.
  const zero = {
    mutate: (request: unknown) => request,
  } as unknown as Parameters<typeof buildMutation>[0];
  const value = {
    attachments: [],
    bankAccountId: "acct-bank",
    bankAccountIfscCode: "SBIN0001234",
    bankAccountName: "Priya",
    bankAccountNumberLast4: "7890",
    bankAccountUpiIdMasked: "",
    chargedTo: "event",
    eventId: "event-1",
    expenseDate: new Date(2026, 9, 25),
    lineItems: [],
    title: "Snacks",
    type: "reimbursement",
  } as unknown as RequestFormValues;
  const argsOf = (request: unknown) =>
    (request as { args: Record<string, unknown> }).args;

  it("sends the picked account by ID, never its details", () => {
    const args = argsOf(buildMutation(zero, value, "r-1", undefined, 0));
    expect(args.claimantBankAccountId).toBe("acct-bank");
    for (const key of [
      "bankAccountIfscCode",
      "bankAccountName",
      "bankAccountNumberLast4",
      "bankAccountUpiIdMasked",
    ]) {
      expect(args).not.toHaveProperty(key);
    }
  });

  it("leaves the payee out of an edit that didn't change it", () => {
    const args = argsOf(
      buildMutation(zero, value, "r-1", "r-1", 0, undefined, false)
    );
    expect(args.claimantBankAccountId).toBeUndefined();
  });

  it("raises for someone else with their account", () => {
    const args = argsOf(
      buildMutation(zero, value, "r-1", undefined, 0, "ravi")
    );
    expect(args.claimantUserId).toBe("ravi");
    expect(args.claimantBankAccountId).toBe("acct-bank");
  });
});
