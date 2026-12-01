import type { Transaction } from "@rocicorp/zero";

import { type Context, requirePrivateUserLoader } from "../context";
import { assertHasPermission } from "../permissions";
import { type BankAccount, type Schema, zql } from "../schema";
import {
  type LockableKalakritiTx,
  requireServerTransaction,
} from "./kalakriti-row-locks";

type Tx = Transaction<Schema>;

export const CHOOSE_CLAIMANT_ACCOUNT_MESSAGE =
  "Choose one of the claimant's saved bank accounts or UPI";
export const CLAIMANT_HAS_NO_ACCOUNT_MESSAGE =
  "The claimant has no saved bank account or UPI. They need to add one in Settings → Bank accounts";

/**
 * The person a reimbursement is for. Without `claimantUserId`, or with your
 * own, it is you. Anyone else needs `requests.create_for_others`, and must be
 * an active, internal user (checked on the server, which sees every user).
 */
export async function resolveClaimant(
  tx: Tx,
  ctx: Context,
  claimantUserId: string | undefined
): Promise<{ claimantId: string; forOthers: boolean }> {
  const claimantId = claimantUserId ?? ctx.userId;
  if (claimantId === ctx.userId) {
    return { claimantId, forOthers: false };
  }
  assertHasPermission(ctx, "requests.create_for_others");
  await assertEligibleClaimant(tx, ctx, claimantId);
  return { claimantId, forOthers: true };
}

/** An active, internal user; the server decides, the client can't see all. */
export async function assertEligibleClaimant(
  tx: Tx,
  ctx: Context,
  claimantId: string
): Promise<void> {
  if (tx.location !== "server") {
    return;
  }
  const claimant = await requirePrivateUserLoader(ctx)(claimantId);
  if (!claimant || claimant.role === "external_user" || !claimant.isActive) {
    throw new Error("Choose an active member as the claimant");
  }
}

/**
 * The claimant's saved account to pay, or null to clear the payee. It must
 * belong to the claimant: the server refuses any other account. When no
 * account is chosen the payee is cleared, unless the claimant has saved
 * accounts (then one must be chosen) or `required` is set (then they need
 * one). The client can't see someone else's accounts unless it loaded them,
 * so it returns what it can and the server decides.
 */
export async function claimantBankAccount(
  tx: Tx,
  claimantId: string,
  bankAccountId: null | string | undefined,
  options: { required: boolean }
): Promise<BankAccount | null> {
  const isServer = tx.location === "server";
  if (bankAccountId) {
    const account = await tx.run(
      zql.bankAccount
        .where("id", bankAccountId)
        .where("userId", claimantId)
        .one()
    );
    if (!account && isServer) {
      throw new Error(CHOOSE_CLAIMANT_ACCOUNT_MESSAGE);
    }
    return account ?? null;
  }
  if (isServer) {
    const accounts = await tx.run(
      zql.bankAccount.where("userId", claimantId).limit(1)
    );
    if (accounts.length > 0) {
      throw new Error(CHOOSE_CLAIMANT_ACCOUNT_MESSAGE);
    }
    if (options.required) {
      throw new Error(CLAIMANT_HAS_NO_ACCOUNT_MESSAGE);
    }
  }
  return null;
}

/**
 * Copies a saved account onto a request as its payee, or clears the payee
 * (`account` null). Account numbers and UPI IDs never sync, so the server
 * decrypts the saved account and encrypts the copy for the request. The
 * client writes only what syncs: an advance payment's name, IFSC, last four
 * and masked UPI ID. A reimbursement syncs no payee at all, because
 * programme leads see the request but not where the claimant is paid.
 */
export async function writeRequestPayout(
  tx: Tx,
  table: "advancePayment" | "reimbursement",
  requestId: string,
  account: BankAccount | null
): Promise<void> {
  if (tx.location === "server") {
    const { writeRequestPayout: write } =
      await import("@pi-dash/db/queries/payouts");
    await write(
      requireServerTransaction(tx as unknown as LockableKalakritiTx),
      table === "advancePayment" ? "advance_payment" : "reimbursement",
      requestId,
      account ? { accountId: account.id, userId: account.userId } : null
    );
    return;
  }
  if (table === "advancePayment") {
    await tx.mutate.advancePayment.update({
      bankAccountIfscCode: account?.ifscCode ?? null,
      bankAccountName: account?.accountName ?? null,
      bankAccountNumberLast4: account?.accountNumberLast4 ?? null,
      bankAccountUpiIdMasked: account?.upiIdMasked ?? null,
      id: requestId,
    });
  }
}

/** A user's display name for history notes and notifications. */
export async function userName(tx: Tx, userId: string): Promise<string> {
  const row = await tx.run(zql.user.where("id", userId).one());
  return row?.name?.trim() || "someone";
}
