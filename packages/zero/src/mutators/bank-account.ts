import { visibleTail } from "@pi-dash/shared/encrypted-values";
import {
  maskUpiId,
  normalizePayoutAccount,
  payoutAccountFields,
  refinePayoutAccount,
} from "@pi-dash/shared/payout-account";
import { defineMutator } from "@rocicorp/zero";
import z from "zod";

import "../context";
import { assertHasPermission } from "../permissions";
import { zql } from "../schema";
import {
  type LockableKalakritiTx,
  requireServerTransaction,
} from "./kalakriti-row-locks";

/** Bank details (number and IFSC), a UPI ID or number, or both. */
export const createBankAccountArgs = z
  .object({ ...payoutAccountFields, id: z.string() })
  .superRefine(refinePayoutAccount);

/**
 * People manage only their own saved payout entries, and need
 * `bank_accounts.manage_own` to create, delete or change the default.
 */
export const bankAccountMutators = {
  /**
   * The account number and UPI ID arrive in clear once, here. The server
   * encrypts them (and refuses one already saved); the client's optimistic
   * row holds only the last four and the masked UPI ID, which is all that
   * syncs.
   */
  create: defineMutator(createBankAccountArgs, async ({ tx, ctx, args }) => {
    assertHasPermission(ctx, "bank_accounts.manage_own");
    const account = normalizePayoutAccount(args);
    const existing = await tx.run(zql.bankAccount.where("userId", ctx.userId));
    const isDefault = existing.length === 0;
    if (tx.location === "server") {
      const { insertSavedAccount } =
        await import("@pi-dash/db/queries/payouts");
      await insertSavedAccount(
        requireServerTransaction(tx as unknown as LockableKalakritiTx),
        {
          account,
          id: args.id,
          isDefault,
          now: new Date(),
          userId: ctx.userId,
        }
      );
      return;
    }
    await tx.mutate.bankAccount.insert({
      accountName: account.accountName,
      accountNumberLast4: account.accountNumber
        ? visibleTail(account.accountNumber)
        : null,
      createdAt: Date.now(),
      id: args.id,
      ifscCode: account.ifscCode,
      isDefault,
      updatedAt: Date.now(),
      upiIdMasked: account.upiId ? maskUpiId(account.upiId) : null,
      userId: ctx.userId,
    });
  }),
  delete: defineMutator(
    z.object({ id: z.string() }),
    async ({ tx, ctx, args }) => {
      assertHasPermission(ctx, "bank_accounts.manage_own");
      const account = await tx.run(zql.bankAccount.where("id", args.id).one());
      if (!account) {
        throw new Error("Bank account not found");
      }
      if (account.userId !== ctx.userId) {
        throw new Error("Unauthorized");
      }
      await tx.mutate.bankAccount.delete({ id: args.id });
      if (account.isDefault) {
        const next = await tx.run(
          zql.bankAccount
            .where("userId", ctx.userId)
            .orderBy("createdAt", "asc")
            .one()
        );
        if (next) {
          await tx.mutate.bankAccount.update({
            id: next.id,
            isDefault: true,
            updatedAt: Date.now(),
          });
        }
      }
    }
  ),
  setDefault: defineMutator(
    z.object({ id: z.string() }),
    async ({ tx, ctx, args }) => {
      assertHasPermission(ctx, "bank_accounts.manage_own");
      const accounts = await tx.run(
        zql.bankAccount.where("userId", ctx.userId)
      );
      const target = accounts.find((a) => a.id === args.id);
      if (!target) {
        throw new Error("Bank account not found");
      }
      // Unset old default(s) first to avoid unique constraint violation
      await Promise.all(
        accounts.map(async (acct) => {
          if (acct.isDefault && acct.id !== args.id) {
            await tx.mutate.bankAccount.update({
              id: acct.id,
              isDefault: false,
              updatedAt: Date.now(),
            });
          }
        })
      );
      // Then set the new default
      if (!target.isDefault) {
        await tx.mutate.bankAccount.update({
          id: args.id,
          isDefault: true,
          updatedAt: Date.now(),
        });
      }
    }
  ),
};
