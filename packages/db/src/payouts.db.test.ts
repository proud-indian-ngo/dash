import { SQL } from "bun";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { uuidv7 } from "uuidv7";
import { afterEach, expect, it, vi } from "vitest";

// biome-ignore lint/performance/noNamespaceImport: the test database needs the full Drizzle schema.
import * as schema from "./schema";
import { advancePayment } from "./schema/advance-payment";
import { user } from "./schema/auth";
import { bankAccount } from "./schema/bank-account";
import { reimbursement } from "./schema/reimbursement";

/*
 * The startup backfill that encrypts payee details left in plain text. How
 * it can fail, each checked below:
 *
 * - No key: it must change nothing (and not throw), since encrypting is
 *   impossible and nulling the plain text would lose the details.
 * - A partial run: a batch that fails must leave the batches before it
 *   committed and its own rows untouched, never encrypted without the plain
 *   text nulled or the reverse; a rerun finishes the rest.
 * - A rerun: rows already encrypted are left alone, so it encrypts nothing.
 * - A row with only a UPI ID (or only a number): the missing part stays
 *   null, with no last four or masked value invented for it.
 * - A batch that comes back exactly full: the loop must ask again rather
 *   than stop.
 * - Ciphertext bound to the wrong row or field would not decrypt where it
 *   is read; each value must open under its own context.
 *
 * Opt in with LEDGER_TEST_DATABASE_URL pointing at a local, migrated
 * database. Every test runs inside a rolled-back transaction, so the
 * backfill's batches are savepoints within it.
 */

const databaseUrl = process.env.LEDGER_TEST_DATABASE_URL;
const localDatabase =
  databaseUrl !== undefined &&
  /^postgres(?:ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1|\[::1\]):\d+\//.test(
    databaseUrl
  );

const KEY = Buffer.alloc(32, 7).toString("base64");
const NOW = new Date("2026-12-01T06:00:00Z");

class Rollback extends Error {}

type Database = ReturnType<typeof drizzle<typeof schema>>;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function load(key: string | undefined) {
  vi.resetModules();
  vi.doMock("@pi-dash/env/server", () => ({
    env: {
      DATA_ENCRYPTION_KEY: key,
      DATABASE_URL: databaseUrl ?? "postgres://localhost:5432/unused",
    },
  }));
  return {
    contexts: await import("./encryption-contexts"),
    encryption: await import("./encryption"),
    payouts: await import("./queries/payouts"),
  };
}

afterEach(() => {
  vi.doUnmock("@pi-dash/env/server");
});

async function inRolledBackTransaction(run: (tx: Tx) => Promise<void>) {
  const client = new SQL(databaseUrl as string, { max: 1 });
  const database = drizzle({ client, schema });
  try {
    await database.transaction(async (tx) => {
      await run(tx);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  } finally {
    await client.close();
  }
}

/** Two saved accounts (bank only, UPI only), a reimbursement and an advance. */
async function seedLegacy(tx: Tx) {
  const ids = {
    advance: uuidv7(),
    bank: uuidv7(),
    reimbursement: uuidv7(),
    upi: uuidv7(),
    user: uuidv7(),
  };
  await tx.insert(user).values({
    email: `${ids.user}@payouts.test`,
    id: ids.user,
    name: "Payout backfill test",
  });
  await tx.insert(bankAccount).values([
    {
      accountName: "Bank only",
      accountNumber: "111122223333",
      createdAt: NOW,
      id: ids.bank,
      ifscCode: "SBIN0001234",
      updatedAt: NOW,
      userId: ids.user,
    },
    {
      accountName: "UPI only",
      createdAt: NOW,
      id: ids.upi,
      updatedAt: NOW,
      upiId: "ravi.k@okaxis",
      userId: ids.user,
    },
  ]);
  await tx.insert(reimbursement).values({
    bankAccountIfscCode: "SBIN0001234",
    bankAccountName: "Bank and UPI",
    bankAccountNumber: "444455556666",
    bankAccountUpiId: "9876543210",
    chargedTo: "organisation",
    createdAt: NOW,
    expenseDate: "2026-11-01",
    id: ids.reimbursement,
    title: "Backfill test",
    updatedAt: NOW,
    userId: ids.user,
  });
  await tx.insert(advancePayment).values({
    bankAccountName: "UPI only",
    bankAccountUpiId: "ravi.k@okaxis",
    createdAt: NOW,
    id: ids.advance,
    title: "Backfill test",
    updatedAt: NOW,
    userId: ids.user,
  });
  return ids;
}

it("changes nothing without a key", async () => {
  const { payouts } = await load(undefined);
  const database = {
    transaction: () => {
      throw new Error("must not open a transaction");
    },
  };
  expect(
    await payouts.encryptLegacyPayouts({ database: database as never })
  ).toBeNull();
});

it.skipIf(!localDatabase)(
  "encrypts each part under its own row, nulls the plain text, and reruns as a no-op",
  async () => {
    const { contexts, encryption, payouts } = await load(KEY);
    await inRolledBackTransaction(async (tx) => {
      // Whatever else the database holds goes first, so counts are ours.
      await payouts.encryptLegacyPayouts({ database: tx });
      const ids = await seedLegacy(tx);

      // A batch of one comes back full every time: the loop must go on.
      expect(
        await payouts.encryptLegacyPayouts({ batchSize: 1, database: tx })
      ).toEqual({ advance_payment: 1, bank_account: 2, reimbursement: 1 });

      const [bank, upi] = await Promise.all(
        [ids.bank, ids.upi].map(async (id) => {
          const [row] = await tx
            .select()
            .from(bankAccount)
            .where(eq(bankAccount.id, id));
          return row;
        })
      );
      expect(bank).toMatchObject({
        accountNumber: null,
        accountNumberLast4: "3333",
        upiId: null,
        upiIdEncrypted: null,
        upiIdMasked: null,
      });
      expect(
        encryption.decryptSecret(
          bank?.accountNumberEncrypted as string,
          contexts.bankAccountNumberContext(ids.bank)
        )
      ).toBe("111122223333");
      expect(upi).toMatchObject({
        accountNumber: null,
        accountNumberEncrypted: null,
        accountNumberLast4: null,
        upiId: null,
        upiIdMasked: "ra•••@okaxis",
      });
      expect(
        encryption.decryptSecret(
          upi?.upiIdEncrypted as string,
          contexts.bankAccountUpiIdContext(ids.upi)
        )
      ).toBe("ravi.k@okaxis");

      const [request] = await tx
        .select()
        .from(reimbursement)
        .where(eq(reimbursement.id, ids.reimbursement));
      expect(request).toMatchObject({
        bankAccountIfscCode: "SBIN0001234",
        bankAccountName: "Bank and UPI",
        bankAccountNumber: null,
        bankAccountNumberLast4: "6666",
        bankAccountUpiId: null,
        bankAccountUpiIdMasked: "••••••3210",
      });
      expect(
        encryption.decryptSecret(
          request?.bankAccountUpiIdEncrypted as string,
          contexts.requestPayoutContext(
            "reimbursement",
            "bank_account_upi_id",
            ids.reimbursement
          )
        )
      ).toBe("9876543210");
      // Another row's context does not open it.
      expect(() =>
        encryption.decryptSecret(
          request?.bankAccountNumberEncrypted as string,
          contexts.requestPayoutContext(
            "advance_payment",
            "bank_account_number",
            ids.reimbursement
          )
        )
      ).toThrow();

      const [advance] = await tx
        .select()
        .from(advancePayment)
        .where(eq(advancePayment.id, ids.advance));
      expect(advance).toMatchObject({
        bankAccountNumberEncrypted: null,
        bankAccountNumberLast4: null,
        bankAccountUpiId: null,
        bankAccountUpiIdMasked: "ra•••@okaxis",
      });

      expect(await payouts.encryptLegacyPayouts({ database: tx })).toEqual({
        advance_payment: 0,
        bank_account: 0,
        reimbursement: 0,
      });
    });
  }
);

it.skipIf(!localDatabase)(
  "keeps committed batches when a later one fails, and a rerun finishes",
  async () => {
    const { payouts } = await load(KEY);
    await inRolledBackTransaction(async (tx) => {
      await payouts.encryptLegacyPayouts({ database: tx });
      const ids = await seedLegacy(tx);

      // Batches of one run the advance payment, an empty batch, then saved
      // accounts: the fourth (the second saved account) fails mid-run.
      let batches = 0;
      const failing = {
        transaction: <T>(run: (inner: Tx) => Promise<T>) => {
          batches += 1;
          return tx.transaction(async (inner) => {
            const result = await run(inner);
            if (batches === 4) {
              throw new Error("connection lost");
            }
            return result;
          });
        },
      };
      await expect(
        payouts.encryptLegacyPayouts({
          batchSize: 1,
          database: failing as never,
        })
      ).rejects.toThrow("connection lost");

      const rows = await tx
        .select({
          encrypted: bankAccount.accountNumberEncrypted,
          plainNumber: bankAccount.accountNumber,
          plainUpi: bankAccount.upiId,
          upiEncrypted: bankAccount.upiIdEncrypted,
        })
        .from(bankAccount)
        .where(inArray(bankAccount.id, [ids.bank, ids.upi]))
        .orderBy(bankAccount.id);
      // The first batch stayed encrypted; the failed one is untouched, its
      // plain text still there and nothing encrypted beside it.
      expect(rows).toEqual([
        {
          encrypted: expect.stringMatching(/^v1\./),
          plainNumber: null,
          plainUpi: null,
          upiEncrypted: null,
        },
        {
          encrypted: null,
          plainNumber: null,
          plainUpi: "ravi.k@okaxis",
          upiEncrypted: null,
        },
      ]);

      expect(await payouts.encryptLegacyPayouts({ database: tx })).toEqual({
        advance_payment: 0,
        bank_account: 1,
        reimbursement: 1,
      });
    });
  }
);
