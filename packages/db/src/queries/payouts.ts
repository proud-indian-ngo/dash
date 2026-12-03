import { visibleTail } from "@pi-dash/shared/encrypted-values";
import {
  findDuplicatePayout,
  maskUpiId,
  type PayoutAccountValues,
} from "@pi-dash/shared/payout-account";
import { and, asc, eq, isNotNull, or, sql } from "drizzle-orm";

import { db } from "..";
import { encryptSecret, hasEncryptionKey, revealSecret } from "../encryption";
import {
  bankAccountNumberContext,
  bankAccountUpiIdContext,
  requestPayoutContext,
} from "../encryption-contexts";
import { advancePayment } from "../schema/advance-payment";
import { bankAccount } from "../schema/bank-account";
import { reimbursement } from "../schema/reimbursement";

/*
 * Where people are paid: saved accounts (`bank_account`) and the copy a
 * reimbursement or advance payment takes. Account numbers and UPI IDs are
 * stored only AES-GCM encrypted, each bound to its table, field and row, with
 * the last four digits and a masked UPI ID beside them in clear. Every write
 * and reveal goes through this module, on the server.
 *
 * The plain-text columns are from before encryption. `encryptLegacyPayouts`
 * moves what is left in them into the encrypted columns on start; nothing else
 * reads them, and the paths that copy or reveal a row seal it first, so a row
 * the backfill hasn't reached yet is never read as empty.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type PayoutTable = "advance_payment" | "reimbursement";
type LegacyTable = "bank_account" | PayoutTable;

/** The account number and UPI ID in clear, as typed or revealed. */
export interface PayoutSecrets {
  accountNumber: string | null;
  upiId: string | null;
}

function requireKey(): void {
  if (!hasEncryptionKey()) {
    throw new Error(
      "Bank and UPI details cannot be stored right now; ask an administrator to configure encryption"
    );
  }
}

function seal(plain: PayoutSecrets, numberContext: string, upiContext: string) {
  requireKey();
  return {
    number: plain.accountNumber
      ? encryptSecret(plain.accountNumber, numberContext)
      : null,
    numberLast4: plain.accountNumber ? visibleTail(plain.accountNumber) : null,
    upi: plain.upiId ? encryptSecret(plain.upiId, upiContext) : null,
    upiMasked: plain.upiId ? maskUpiId(plain.upiId) : null,
  };
}

/** A saved account's encrypted columns, with the plain text cleared. */
export function sealSavedAccount(id: string, plain: PayoutSecrets) {
  const sealed = seal(
    plain,
    bankAccountNumberContext(id),
    bankAccountUpiIdContext(id)
  );
  return {
    accountNumber: null,
    accountNumberEncrypted: sealed.number,
    accountNumberLast4: sealed.numberLast4,
    upiId: null,
    upiIdEncrypted: sealed.upi,
    upiIdMasked: sealed.upiMasked,
  };
}

/** A request's encrypted payee columns, with the plain text cleared. */
export function sealRequestPayout(
  table: PayoutTable,
  id: string,
  plain: PayoutSecrets
) {
  const sealed = seal(
    plain,
    requestPayoutContext(table, "bank_account_number", id),
    requestPayoutContext(table, "bank_account_upi_id", id)
  );
  return {
    bankAccountNumber: null,
    bankAccountNumberEncrypted: sealed.number,
    bankAccountNumberLast4: sealed.numberLast4,
    bankAccountUpiId: null,
    bankAccountUpiIdEncrypted: sealed.upi,
    bankAccountUpiIdMasked: sealed.upiMasked,
  };
}

function open(
  stored: { number: string | null; upi: string | null },
  numberContext: string,
  upiContext: string
): PayoutSecrets {
  return {
    accountNumber: stored.number
      ? revealSecret(stored.number, numberContext)
      : null,
    upiId: stored.upi ? revealSecret(stored.upi, upiContext) : null,
  };
}

const LEGACY_TABLES = {
  advance_payment: {
    id: advancePayment.id,
    number: advancePayment.bankAccountNumber,
    table: advancePayment,
    upi: advancePayment.bankAccountUpiId,
  },
  bank_account: {
    id: bankAccount.id,
    number: bankAccount.accountNumber,
    table: bankAccount,
    upi: bankAccount.upiId,
  },
  reimbursement: {
    id: reimbursement.id,
    number: reimbursement.bankAccountNumber,
    table: reimbursement,
    upi: reimbursement.bankAccountUpiId,
  },
} as const;

/**
 * Encrypts up to `limit` rows that still hold plain text (just `id` when
 * given) and nulls the plain text, in the caller's transaction. A batch skips
 * rows another backfill holds; a single row waits for it.
 */
async function sealLegacyRows(
  tx: Tx,
  name: LegacyTable,
  options: { id?: string; limit: number }
): Promise<number> {
  const columns = LEGACY_TABLES[name];
  const query = tx
    .select({ id: columns.id, number: columns.number, upi: columns.upi })
    .from(columns.table as typeof bankAccount)
    .where(
      and(
        or(isNotNull(columns.number), isNotNull(columns.upi)),
        options.id ? eq(columns.id, options.id) : undefined
      )
    )
    .orderBy(asc(columns.id))
    .limit(options.limit);
  const rows = options.id
    ? await query.for("update")
    : await query.for("update", { skipLocked: true });
  for (const row of rows) {
    const plain = { accountNumber: row.number, upiId: row.upi };
    if (name === "bank_account") {
      await tx
        .update(bankAccount)
        .set(sealSavedAccount(row.id, plain))
        .where(eq(bankAccount.id, row.id));
    } else if (name === "reimbursement") {
      await tx
        .update(reimbursement)
        .set(sealRequestPayout(name, row.id, plain))
        .where(eq(reimbursement.id, row.id));
    } else {
      await tx
        .update(advancePayment)
        .set(sealRequestPayout(name, row.id, plain))
        .where(eq(advancePayment.id, row.id));
    }
  }
  return rows.length;
}

const sealLegacyRow = (tx: Tx, name: LegacyTable, id: string) =>
  sealLegacyRows(tx, name, { id, limit: 1 });

/**
 * Encrypts every payee value still in a plain-text column, table by table,
 * one committed batch at a time, so a failure keeps the batches before it
 * and a rerun picks up the rest. Returns the rows encrypted per table; null
 * when there is no key to encrypt with (then nothing changes).
 */
export async function encryptLegacyPayouts(
  options: {
    batchSize?: number;
    /** Where each batch's transaction opens; tests pass an outer one. */
    database?: Pick<Tx, "transaction">;
  } = {}
): Promise<Record<LegacyTable, number> | null> {
  if (!hasEncryptionKey()) {
    return null;
  }
  const { batchSize = 200, database = db } = options;
  const counts: Record<LegacyTable, number> = {
    advance_payment: 0,
    bank_account: 0,
    reimbursement: 0,
  };
  for (const name of Object.keys(counts) as LegacyTable[]) {
    for (;;) {
      const sealed = await database.transaction((tx) =>
        sealLegacyRows(tx, name, { limit: batchSize })
      );
      counts[name] += sealed;
      if (sealed < batchSize) {
        break;
      }
    }
  }
  return counts;
}

/** Plain-text rows left per table, for the backfill's log. */
export async function countLegacyPayouts(): Promise<
  Record<LegacyTable, number>
> {
  const counts = await Promise.all(
    (Object.keys(LEGACY_TABLES) as LegacyTable[]).map(async (name) => {
      const columns = LEGACY_TABLES[name];
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(columns.table as typeof bankAccount)
        .where(or(isNotNull(columns.number), isNotNull(columns.upi)));
      return [name, row?.count ?? 0] as const;
    })
  );
  return Object.fromEntries(counts) as Record<LegacyTable, number>;
}

/**
 * Saves a new payout account for `userId`, encrypted. Refuses an account
 * number or UPI ID the person has already saved: the values are encrypted,
 * so the check decrypts their other entries under a per-person lock.
 */
export async function insertSavedAccount(
  tx: Tx,
  input: {
    account: PayoutAccountValues;
    id: string;
    isDefault: boolean;
    now: Date;
    userId: string;
  }
): Promise<void> {
  requireKey();
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`bank_account:${input.userId}`}))`
  );
  const legacy = await tx
    .select({ id: bankAccount.id })
    .from(bankAccount)
    .where(
      and(
        eq(bankAccount.userId, input.userId),
        or(isNotNull(bankAccount.accountNumber), isNotNull(bankAccount.upiId))
      )
    );
  for (const row of legacy) {
    await sealLegacyRow(tx, "bank_account", row.id);
  }
  const saved = await tx
    .select({
      id: bankAccount.id,
      number: bankAccount.accountNumberEncrypted,
      upi: bankAccount.upiIdEncrypted,
    })
    .from(bankAccount)
    .where(eq(bankAccount.userId, input.userId));
  const existing = saved.map((row) =>
    open(row, bankAccountNumberContext(row.id), bankAccountUpiIdContext(row.id))
  );
  const duplicate = findDuplicatePayout(existing, input.account);
  if (duplicate) {
    throw new Error(duplicate.message);
  }
  await tx.insert(bankAccount).values({
    accountName: input.account.accountName,
    createdAt: input.now,
    id: input.id,
    ifscCode: input.account.ifscCode,
    isDefault: input.isDefault,
    updatedAt: input.now,
    userId: input.userId,
    ...sealSavedAccount(input.id, input.account),
  });
}

/**
 * Sets a request's payee to a copy of one of `userId`'s saved accounts,
 * re-encrypted for the request, or clears it (`source` null).
 */
export async function writeRequestPayout(
  tx: Tx,
  table: PayoutTable,
  requestId: string,
  source: { accountId: string; userId: string } | null
): Promise<void> {
  let values: Record<string, string | null> = {
    bankAccountIfscCode: null,
    bankAccountName: null,
    bankAccountNumber: null,
    bankAccountNumberEncrypted: null,
    bankAccountNumberLast4: null,
    bankAccountUpiId: null,
    bankAccountUpiIdEncrypted: null,
    bankAccountUpiIdMasked: null,
  };
  if (source) {
    await sealLegacyRow(tx, "bank_account", source.accountId);
    const [account] = await tx
      .select({
        accountName: bankAccount.accountName,
        ifscCode: bankAccount.ifscCode,
        number: bankAccount.accountNumberEncrypted,
        upi: bankAccount.upiIdEncrypted,
      })
      .from(bankAccount)
      .where(
        and(
          eq(bankAccount.id, source.accountId),
          eq(bankAccount.userId, source.userId)
        )
      );
    if (!account) {
      throw new Error("Bank account not found");
    }
    values = {
      bankAccountIfscCode: account.ifscCode,
      bankAccountName: account.accountName,
      ...sealRequestPayout(
        table,
        requestId,
        open(
          account,
          bankAccountNumberContext(source.accountId),
          bankAccountUpiIdContext(source.accountId)
        )
      ),
    };
  }
  if (table === "reimbursement") {
    await tx
      .update(reimbursement)
      .set(values)
      .where(eq(reimbursement.id, requestId));
  } else {
    await tx
      .update(advancePayment)
      .set(values)
      .where(eq(advancePayment.id, requestId));
  }
}

/** A saved account's owner, for the reveal check; null when it is gone. */
export async function savedAccountOwner(
  accountId: string
): Promise<string | null> {
  const [row] = await db
    .select({ userId: bankAccount.userId })
    .from(bankAccount)
    .where(eq(bankAccount.id, accountId));
  return row?.userId ?? null;
}

/** A saved account's full number and UPI ID. The caller checks access and audits. */
export async function revealSavedAccount(
  accountId: string
): Promise<PayoutSecrets | null> {
  return await db.transaction(async (tx) => {
    await sealLegacyRow(tx, "bank_account", accountId);
    const [row] = await tx
      .select({
        number: bankAccount.accountNumberEncrypted,
        upi: bankAccount.upiIdEncrypted,
      })
      .from(bankAccount)
      .where(eq(bankAccount.id, accountId));
    return row
      ? open(
          row,
          bankAccountNumberContext(accountId),
          bankAccountUpiIdContext(accountId)
        )
      : null;
  });
}

/** A request's masked payee and its claimant, for display and access checks. */
export async function requestPayout(table: PayoutTable, requestId: string) {
  const source = table === "reimbursement" ? reimbursement : advancePayment;
  const [row] = await db
    .select({
      bankAccountIfscCode: source.bankAccountIfscCode,
      bankAccountName: source.bankAccountName,
      bankAccountNumberLast4: source.bankAccountNumberLast4,
      bankAccountUpiIdMasked: source.bankAccountUpiIdMasked,
      userId: source.userId,
    })
    .from(source as typeof reimbursement)
    .where(eq(source.id, requestId));
  return row ?? null;
}

/** A request's full payee number and UPI ID. The caller checks access and audits. */
export async function revealRequestPayout(
  table: PayoutTable,
  requestId: string
): Promise<PayoutSecrets | null> {
  const source = table === "reimbursement" ? reimbursement : advancePayment;
  return await db.transaction(async (tx) => {
    await sealLegacyRow(tx, table, requestId);
    const [row] = await tx
      .select({
        number: source.bankAccountNumberEncrypted,
        upi: source.bankAccountUpiIdEncrypted,
      })
      .from(source as typeof reimbursement)
      .where(eq(source.id, requestId));
    return row
      ? open(
          row,
          requestPayoutContext(table, "bank_account_number", requestId),
          requestPayoutContext(table, "bank_account_upi_id", requestId)
        )
      : null;
  });
}
