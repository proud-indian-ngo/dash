import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";

export const bankAccount = pgTable(
  "bank_account",
  {
    /** The account holder, or the name on UPI for a UPI-only entry. */
    accountName: text("account_name").notNull(),
    /**
     * Plain text from before encryption. The startup backfill
     * (`encryptLegacyPayouts`) moves it into the encrypted column and nulls
     * it; nothing else reads it. A later release drops it.
     */
    accountNumber: text("account_number"),
    /**
     * The account number, AES-GCM encrypted (`bankAccountNumberContext`).
     * Bank details are set together with the IFSC or not at all.
     */
    accountNumberEncrypted: text("account_number_encrypted"),
    /** Shown in clear beside the encrypted number (`visibleTail`). */
    accountNumberLast4: text("account_number_last4"),
    createdAt: timestamp("created_at").notNull(),
    id: uuid("id").primaryKey(),
    ifscCode: text("ifsc_code"),
    isDefault: boolean("is_default").default(false).notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    /** Plain text from before encryption; see `accountNumber`. */
    upiId: text("upi_id"),
    /**
     * A UPI ID or the mobile number linked to UPI, alongside or instead of
     * bank details, AES-GCM encrypted (`bankAccountUpiIdContext`).
     */
    upiIdEncrypted: text("upi_id_encrypted"),
    /** The UPI ID with its handle masked (`maskUpiId`). */
    upiIdMasked: text("upi_id_masked"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("bank_account_userId_accountNumber_uidx").on(
      table.userId,
      table.accountNumber
    ),
    uniqueIndex("bank_account_userId_upiId_uidx").on(table.userId, table.upiId),
    uniqueIndex("bank_account_userId_isDefault_uidx")
      .on(table.userId)
      .where(sql`is_default = true`),
    check(
      "bank_account_ifsc_format_chk",
      sql`ifsc_code IS NULL OR ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'`
    ),
    // Bank details complete or absent, and at least one way to pay. Rows
    // the startup backfill hasn't reached yet still hold plain text.
    check(
      "bank_account_payout_chk",
      sql`(coalesce(account_number_encrypted, account_number) IS NULL) = (ifsc_code IS NULL) AND (coalesce(account_number_encrypted, account_number, upi_id_encrypted, upi_id) IS NOT NULL)`
    ),
  ]
);

export const bankAccountRelations = relations(bankAccount, ({ one }) => ({
  user: one(user, {
    fields: [bankAccount.userId],
    references: [user.id],
  }),
}));
