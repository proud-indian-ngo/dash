import { beforeEach, describe, expect, it, mock } from "bun:test";

const enqueue = mock();
mock.module("@pi-dash/jobs/enqueue", () => ({ enqueue }));

// The real copy decrypts the saved account and re-encrypts it for the
// request; here it records which saved account the request is paid from.
mock.module("@pi-dash/db/queries/payouts", () => ({
  writeRequestPayout: async (
    tx: {
      update: () => {
        set: (values: Record<string, unknown>) => {
          where: () => Promise<void>;
        };
      };
    },
    _table: string,
    _requestId: string,
    source: { accountId: string } | null
  ) => {
    await tx
      .update()
      .set({ payoutAccountId: source?.accountId ?? null })
      .where();
  },
}));

import type { AsyncTask } from "../../context";
import {
  matchesScope,
  type ScopeAst,
  type ScopeRow,
  type ScopeTables,
} from "../../queries/query-scope-test-utils";
import {
  CHOOSE_CLAIMANT_ACCOUNT_MESSAGE,
  CLAIMANT_HAS_NO_ACCOUNT_MESSAGE,
} from "../claimant";
import { changeClaimantSchema, reimbursementMutators } from "../reimbursement";

type Row = Record<string, unknown>;

const UNALLOCATED = "01930000-0000-7000-8000-000000000009";

function createDb(
  seed: Partial<Record<string, Row[]>> = {},
  location: "client" | "server" = "server"
) {
  const tables: Record<string, Row[]> = {
    appConfig: [],
    bankAccount: [
      {
        accountName: "Ravi Kumar",
        accountNumber: "111122223333",
        id: "acct-ravi",
        ifscCode: "SBIN0001234",
        isDefault: true,
        userId: "ravi",
      },
      {
        accountName: "Meena S",
        accountNumber: "999988887777",
        id: "acct-meena",
        ifscCode: "HDFC0001234",
        isDefault: true,
        userId: "meena",
      },
    ],
    programme: [{ active: true, id: UNALLOCATED, name: "Unallocated" }],
    reimbursement: [],
    reimbursementAttachment: [],
    reimbursementHistory: [],
    reimbursementLineItem: [],
    user: [
      { id: "asha", isActive: true, name: "Asha", role: "finance_admin" },
      { id: "ravi", isActive: true, name: "Ravi", role: "volunteer" },
      { id: "meena", isActive: true, name: "Meena", role: "volunteer" },
      { id: "nobank", isActive: true, name: "Nobank", role: "volunteer" },
      { id: "gone", isActive: false, name: "Gone", role: "volunteer" },
      { id: "guest", isActive: true, name: "Guest", role: "external_user" },
    ],
    ...seed,
  };
  const tableApi = (table: string) => ({
    delete: async (row: Row) => {
      tables[table] = (tables[table] ?? []).filter(
        (item) => item.id !== row.id
      );
    },
    insert: async (row: Row) => {
      tables[table] ??= [];
      tables[table].push(row);
    },
    update: async (row: Row) => {
      const current = tables[table]?.find((item) => item.id === row.id);
      if (!current) {
        throw new Error(`Missing ${table} ${String(row.id)}`);
      }
      Object.assign(current, row);
    },
  });
  const tx = {
    // Payee details aren't synced: the server writes them with Drizzle, on
    // the request just inserted or changed (one per test).
    dbTransaction: {
      wrappedTransaction: {
        execute: async () => [],
        update: () => ({
          set: (values: Row) => ({
            where: async () => {
              Object.assign(tables.reimbursement?.at(-1) ?? {}, values);
            },
          }),
        }),
      },
    },
    location,
    mutate: new Proxy(
      {},
      { get: (_target, table: string) => tableApi(table) }
    ) as Record<string, ReturnType<typeof tableApi>>,
    run: async (query: { ast: ScopeAst; format: { singular: boolean } }) => {
      const result = (tables[query.ast.table] ?? []).filter((row) =>
        matchesScope(
          row as ScopeRow,
          query.ast.where,
          tables as unknown as ScopeTables
        )
      );
      return query.format.singular ? result[0] : result;
    },
  };
  const rows = (table: string): Row[] => tables[table] ?? [];
  return { rows, tables, tx };
}

function context(userId: string, permissions: string[]) {
  const privateUsers: Record<string, Record<string, unknown>> = {
    asha: { isActive: true, name: "Asha", role: "finance_admin" },
    gone: { isActive: false, name: "Gone", role: "volunteer" },
    guest: { isActive: true, name: "Guest", role: "external_user" },
    meena: { isActive: true, name: "Meena", role: "volunteer" },
    nobank: { isActive: true, name: "Nobank", role: "volunteer" },
    ravi: { isActive: true, name: "Ravi", role: "volunteer" },
  };
  return {
    asyncTasks: [] as AsyncTask[],
    enqueue,
    loadPrivateUser: async (id: string) => {
      const privateUser = privateUsers[id];
      return privateUser
        ? {
            banned: false,
            email: `${id}@example.com`,
            phone: null,
            ...privateUser,
          }
        : null;
    },
    permissions,
    role: "finance_admin",
    traceId: "trace-1",
    userId,
  };
}

const financeCtx = () =>
  context("asha", [
    "requests.create",
    "requests.create_for_others",
    "requests.view_all",
  ]);
const volunteerCtx = () => context("ravi", ["requests.create"]);

const createArgs = {
  attachments: [],
  chargedTo: "organisation",
  expenseDate: Date.parse("2026-09-01"),
  id: "r-1",
  lineItems: [
    {
      amountPaise: 50_000,
      categoryId: "cat-1",
      description: "Auto fare",
      id: "li-1",
      sortOrder: 0,
    },
  ],
  title: "Travel",
};

async function runTasks(tasks: AsyncTask[]) {
  for (const task of tasks) {
    await task.fn();
  }
}

beforeEach(() => {
  enqueue.mockReset();
});

describe("reimbursement.create for someone else", () => {
  it("keeps a self-claim owned and raised by the submitter", async () => {
    const db = createDb();
    const ctx = volunteerCtx();
    await reimbursementMutators.create.fn({
      args: createArgs,
      ctx,
      tx: db.tx,
    } as never);
    const [row] = db.rows("reimbursement");
    expect(row).toMatchObject({ createdBy: "ravi", userId: "ravi" });
    // No account chosen: the payee is left as it is.
    expect(row).not.toHaveProperty("payoutAccountId");
    expect(db.rows("reimbursementHistory")[0]?.note).toBeNull();
    await runTasks(ctx.asyncTasks);
    expect(enqueue.mock.calls.map(([name]) => name)).toEqual([
      "notify-reimbursement-submitted",
    ]);
  });

  it("refuses a claim for someone else without requests.create_for_others", async () => {
    const db = createDb();
    await expect(
      reimbursementMutators.create.fn({
        args: {
          ...createArgs,
          claimantBankAccountId: "acct-meena",
          claimantUserId: "meena",
        },
        ctx: volunteerCtx(),
        tx: db.tx,
      } as never)
    ).rejects.toThrow("Unauthorized");
    expect(db.rows("reimbursement")).toHaveLength(0);
  });

  it("fails closed on the server without the private user loader", async () => {
    const db = createDb();
    const { loadPrivateUser: _loadPrivateUser, ...ctx } = financeCtx();

    await expect(
      reimbursementMutators.create.fn({
        args: {
          ...createArgs,
          claimantBankAccountId: "acct-ravi",
          claimantUserId: "ravi",
        },
        ctx,
        tx: db.tx,
      } as never)
    ).rejects.toThrow("Private user loader is required");
    expect(db.rows("reimbursement")).toHaveLength(0);
  });

  it("makes the claimant the owner, records the creator and pays the claimant's account", async () => {
    const db = createDb();
    const ctx = financeCtx();
    await reimbursementMutators.create.fn({
      args: {
        ...createArgs,
        claimantBankAccountId: "acct-ravi",
        claimantUserId: "ravi",
      },
      ctx,
      tx: db.tx,
    } as never);

    expect(db.rows("reimbursement")[0]).toMatchObject({
      createdBy: "asha",
      payoutAccountId: "acct-ravi",
      userId: "ravi",
    });
    expect(db.rows("reimbursementHistory")[0]).toMatchObject({
      action: "created",
      actorId: "asha",
      note: "Raised by Asha for Ravi",
    });

    await runTasks(ctx.asyncTasks);
    expect(enqueue).toHaveBeenCalledWith(
      "notify-reimbursement-submitted",
      {
        reimbursementId: "r-1",
        submitterName: "Asha for Ravi",
        title: "Travel",
      },
      { traceId: "trace-1" }
    );
    expect(enqueue).toHaveBeenCalledWith(
      "notify-reimbursement-raised-for-you",
      {
        claimantId: "ravi",
        raisedByName: "Asha",
        reimbursementId: "r-1",
        title: "Travel",
      },
      { traceId: "trace-1" }
    );
  });

  it("runs on the client without the server's checks or payee details", async () => {
    const db = createDb({}, "client");
    await reimbursementMutators.create.fn({
      args: {
        ...createArgs,
        claimantBankAccountId: "acct-ravi",
        claimantUserId: "ravi",
      },
      ctx: financeCtx(),
      tx: db.tx,
    } as never);
    expect(db.rows("reimbursement")[0]).toMatchObject({
      createdBy: "asha",
      userId: "ravi",
    });
    expect(db.rows("reimbursement")[0]).not.toHaveProperty("payoutAccountId");
  });

  it("refuses a bank account that isn't the claimant's", async () => {
    const db = createDb();
    await expect(
      reimbursementMutators.create.fn({
        args: {
          ...createArgs,
          claimantBankAccountId: "acct-meena",
          claimantUserId: "ravi",
        },
        ctx: financeCtx(),
        tx: db.tx,
      } as never)
    ).rejects.toThrow(CHOOSE_CLAIMANT_ACCOUNT_MESSAGE);
    expect(db.rows("reimbursement")).toHaveLength(0);
  });

  it("refuses a claimant without a saved bank account", async () => {
    const db = createDb();
    await expect(
      reimbursementMutators.create.fn({
        args: { ...createArgs, claimantUserId: "nobank" },
        ctx: financeCtx(),
        tx: db.tx,
      } as never)
    ).rejects.toThrow(CLAIMANT_HAS_NO_ACCOUNT_MESSAGE);
  });

  it("refuses an inactive or external claimant", async () => {
    for (const claimantUserId of ["gone", "guest", "missing"]) {
      const db = createDb();
      await expect(
        reimbursementMutators.create.fn({
          args: { ...createArgs, claimantUserId },
          ctx: financeCtx(),
          tx: db.tx,
        } as never)
      ).rejects.toThrow("Choose an active member as the claimant");
    }
  });
});

function seededRequest(
  status: "approved" | "pending" | "rejected",
  location: "client" | "server" = "server"
) {
  return createDb(
    {
      reimbursement: [
        {
          createdBy: "asha",
          id: "r-1",
          payoutAccountId: "acct-ravi",
          rejectionReason: status === "rejected" ? "Duplicate" : null,
          status,
          title: "Travel",
          userId: "ravi",
        },
      ],
      reimbursementLineItem: [
        {
          amountPaise: 50_000,
          generateVoucher: true,
          id: "li-voucher",
          reimbursementId: "r-1",
          signedVoucherAttachmentId: "att-signed",
          voucherAttachmentId: "att-voucher",
        },
        {
          amountPaise: 20_000,
          generateVoucher: false,
          id: "li-plain",
          reimbursementId: "r-1",
          signedVoucherAttachmentId: null,
          voucherAttachmentId: null,
        },
      ],
    },
    location
  );
}

const changeArgs = {
  bankAccountId: "acct-meena",
  id: "r-1",
  previousUserId: "ravi",
  reason: "Meena paid for the auto, not Ravi",
  userId: "meena",
};

describe("reimbursement.changeClaimant", () => {
  for (const status of ["pending", "approved", "rejected"] as const) {
    it(`moves a ${status} request to the new claimant with a reason`, async () => {
      const db = seededRequest(status);
      const ctx = financeCtx();
      await reimbursementMutators.changeClaimant.fn({
        args: changeArgs,
        ctx,
        tx: db.tx,
      } as never);

      expect(db.rows("reimbursement")[0]).toMatchObject({
        createdBy: "asha",
        payoutAccountId: "acct-meena",
        status,
        userId: "meena",
      });
      const history = db.rows("reimbursementHistory")[0];
      expect(history).toMatchObject({
        action: "updated",
        actorId: "asha",
        metadata: { fromUserId: "ravi", toUserId: "meena" },
        note: "Claimant changed from Ravi to Meena. Reason: Meena paid for the auto, not Ravi",
      });
      // The voucher printed the old claimant: unlinked, files kept.
      expect(
        db.rows("reimbursementLineItem").find((li) => li.id === "li-voucher")
      ).toMatchObject({
        signedVoucherAttachmentId: null,
        voucherAttachmentId: null,
      });

      await runTasks(ctx.asyncTasks);
      const names = enqueue.mock.calls.map(([name]) => name);
      expect(names).toContain("notify-reimbursement-claimant-changed");
      const notification = enqueue.mock.calls.find(
        ([name]) => name === "notify-reimbursement-claimant-changed"
      )?.[1] as Record<string, unknown>;
      expect(notification).toMatchObject({
        changedByName: "Asha",
        newClaimantId: "meena",
        newClaimantName: "Meena",
        previousClaimantId: "ravi",
        reason: changeArgs.reason,
        reimbursementId: "r-1",
        title: "Travel",
      });
      expect(typeof notification.changedAt).toBe("number");
      // Only an approved request gets a fresh voucher naming the new claimant.
      expect(names.includes("generate-cash-voucher")).toBe(
        status === "approved"
      );
    });
  }

  it("queues the books to reverse and repost the request to its new claimant", async () => {
    const db = seededRequest("approved");
    const ctx = financeCtx();
    await reimbursementMutators.changeClaimant.fn({
      args: changeArgs,
      ctx,
      tx: db.tx,
    } as never);
    await runTasks(ctx.asyncTasks);
    expect(
      enqueue.mock.calls.filter(([name]) => name === "ledger-post-source")
    ).toEqual([
      [
        "ledger-post-source",
        { sourceId: "r-1", sourceType: "reimbursement" },
        { singletonKey: "reimbursement:r-1", traceId: "trace-1" },
      ],
    ]);
  });

  it("queues nothing for the books from the client's optimistic run", async () => {
    const db = seededRequest("approved", "client");
    const ctx = financeCtx();
    await reimbursementMutators.changeClaimant.fn({
      args: changeArgs,
      ctx,
      tx: db.tx,
    } as never);
    expect(ctx.asyncTasks).toEqual([]);
  });

  it("queues fresh vouchers only for opted-in items on an approved request", async () => {
    const db = seededRequest("approved");
    const ctx = financeCtx();
    await reimbursementMutators.changeClaimant.fn({
      args: changeArgs,
      ctx,
      tx: db.tx,
    } as never);
    await runTasks(ctx.asyncTasks);
    expect(
      enqueue.mock.calls.filter(([name]) => name === "generate-cash-voucher")
    ).toEqual([
      [
        "generate-cash-voucher",
        {
          approverUserId: "asha",
          lineItemId: "li-voucher",
          reimbursementId: "r-1",
        },
        { singletonKey: "voucher-li-voucher", traceId: "trace-1" },
      ],
    ]);
  });

  it("needs requests.create_for_others", async () => {
    const db = seededRequest("pending");
    await expect(
      reimbursementMutators.changeClaimant.fn({
        args: changeArgs,
        ctx: context("asha", ["requests.view_all", "requests.approve"]),
        tx: db.tx,
      } as never)
    ).rejects.toThrow("Unauthorized");
    expect(db.rows("reimbursement")[0]?.userId).toBe("ravi");
  });

  it("requires a reason", () => {
    expect(
      changeClaimantSchema.safeParse({ ...changeArgs, reason: "   " }).success
    ).toBe(false);
  });

  it("refuses when the claimant changed meanwhile or is unchanged", async () => {
    const db = seededRequest("pending");
    await expect(
      reimbursementMutators.changeClaimant.fn({
        args: { ...changeArgs, previousUserId: "someone-else" },
        ctx: financeCtx(),
        tx: db.tx,
      } as never)
    ).rejects.toThrow("The claimant changed meanwhile");
    await expect(
      reimbursementMutators.changeClaimant.fn({
        args: { ...changeArgs, bankAccountId: "acct-ravi", userId: "ravi" },
        ctx: financeCtx(),
        tx: db.tx,
      } as never)
    ).rejects.toThrow("already the claimant");
  });

  it("refuses the previous claimant's bank account", async () => {
    const db = seededRequest("approved");
    await expect(
      reimbursementMutators.changeClaimant.fn({
        args: { ...changeArgs, bankAccountId: "acct-ravi" },
        ctx: financeCtx(),
        tx: db.tx,
      } as never)
    ).rejects.toThrow(CHOOSE_CLAIMANT_ACCOUNT_MESSAGE);
    expect(db.rows("reimbursement")[0]?.payoutAccountId).toBe("acct-ravi");
  });

  it("requires choosing an account when the new claimant has one", async () => {
    const db = seededRequest("pending");
    await expect(
      reimbursementMutators.changeClaimant.fn({
        args: { ...changeArgs, bankAccountId: null },
        ctx: financeCtx(),
        tx: db.tx,
      } as never)
    ).rejects.toThrow(CHOOSE_CLAIMANT_ACCOUNT_MESSAGE);
  });

  it("clears the bank details when the new claimant has no saved account", async () => {
    const db = seededRequest("pending");
    await reimbursementMutators.changeClaimant.fn({
      args: { ...changeArgs, bankAccountId: null, userId: "nobank" },
      ctx: financeCtx(),
      tx: db.tx,
    } as never);
    expect(db.rows("reimbursement")[0]).toMatchObject({
      payoutAccountId: null,
      userId: "nobank",
    });
  });
});
