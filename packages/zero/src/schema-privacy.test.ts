import { describe, expect, it } from "bun:test";

import { schema } from "./schema";

describe("synced user privacy", () => {
  it("exposes only public identity fields through every user relation", () => {
    expect(Object.keys(schema.tables.user.columns).sort()).toEqual([
      "id",
      "image",
      "name",
      "role",
    ]);
  });

  it("syncs payee account numbers and UPI IDs only masked", () => {
    const payeeColumns = [
      "accountNumber",
      "accountNumberEncrypted",
      "upiId",
      "upiIdEncrypted",
      "bankAccountNumber",
      "bankAccountNumberEncrypted",
      "bankAccountUpiId",
      "bankAccountUpiIdEncrypted",
    ];
    for (const table of ["advancePayment", "bankAccount", "reimbursement"]) {
      const columns = Object.keys(
        schema.tables[table as keyof typeof schema.tables].columns
      );
      expect(columns.filter((c) => payeeColumns.includes(c))).toEqual([]);
    }
  });

  it("does not expose authentication credentials or sessions", () => {
    for (const table of ["account", "session", "twoFactor", "verification"]) {
      expect(schema.tables).not.toHaveProperty(table);
    }
  });
});
