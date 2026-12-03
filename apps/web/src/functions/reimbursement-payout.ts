import {
  requestPayout,
  revealRequestPayout as revealRequestPayoutRow,
  revealSavedAccount,
  savedAccountOwner,
} from "@pi-dash/db/queries/payouts";
import { resolvePermissions } from "@pi-dash/db/queries/resolve-permissions";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import { runSessionAuditedAction } from "@/lib/audit";
import { mapUnreadableValue } from "@/lib/encrypted-reveal";
import { HttpError } from "@/lib/http-error";
import { canRevealRequestPayout } from "@/lib/payout-access";
import { authMiddleware } from "@/middleware/auth";

/*
 * Payee account numbers and UPI IDs are stored encrypted and never sync.
 * Screens show the last four and a masked UPI ID; the full values come only
 * from the audited reveals here.
 */

/** Where the claimant is paid, masked: copied from their saved account. */
export interface ReimbursementPayout {
  bankAccountIfscCode: null | string;
  bankAccountName: null | string;
  bankAccountNumberLast4: null | string;
  bankAccountUpiIdMasked: null | string;
}

async function permissionsOf(session: { user: { role?: string | null } }) {
  return await resolvePermissions(session.user.role ?? "unoriented_volunteer");
}

/**
 * A reimbursement's payee stays out of Zero, because programme leads see the
 * requests charged to their programme but not where the claimant is paid.
 * The claimant and `requests.view_all` holders read it here, masked. POST so
 * the response is never cached along the way.
 */
export const getReimbursementPayout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.guid() }))
  .handler(async ({ context, data }): Promise<ReimbursementPayout> => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    const row = await requestPayout("reimbursement", data.id);
    if (!row) {
      throw new HttpError(404, "Reimbursement not found");
    }
    const { userId, ...payout } = row;
    if (
      userId !== context.session.user.id &&
      !(await permissionsOf(context.session)).includes("requests.view_all")
    ) {
      throw new HttpError(403, "Forbidden");
    }
    return payout;
  });

const requestTypes = {
  advance_payment: { action: "advancePayment", table: "advance_payment" },
  reimbursement: { action: "reimbursement", table: "reimbursement" },
} as const;

/**
 * A reimbursement's or advance payment's full payee account number and UPI
 * ID, for the claimant and those who pay them (`canRevealRequestPayout`).
 * Every reveal is recorded in the audit ledger.
 */
export const revealRequestPayout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      id: z.guid(),
      type: z.enum(["advance_payment", "reimbursement"]),
    })
  )
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    const { session } = context;
    const { action, table } = requestTypes[data.type];
    const row = await requestPayout(table, data.id);
    if (!row) {
      throw new HttpError(404, "Request not found");
    }
    if (
      !canRevealRequestPayout(
        await permissionsOf(session),
        session.user.id,
        row.userId
      )
    ) {
      throw new HttpError(403, "Forbidden");
    }
    return await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: `${action}.bank_account.reveal`,
        target: { id: data.id, type: action },
      },
      async () =>
        await mapUnreadableValue(
          {
            action: `${action}.bank_account.reveal`,
            ids: { requestId: data.id },
            path: "revealRequestPayout",
            what: "payment details",
          },
          () => revealRequestPayoutRow(table, data.id)
        )
    );
  });

/** One of your own saved accounts in full. Audited like the other reveals. */
export const revealBankAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.guid() }))
  .handler(async ({ context, data }) => {
    if (!context.session) {
      throw new HttpError(401, "Unauthorized");
    }
    const { session } = context;
    const owner = await savedAccountOwner(data.id);
    if (!owner) {
      throw new HttpError(404, "Bank account not found");
    }
    if (owner !== session.user.id) {
      throw new HttpError(403, "Forbidden");
    }
    return await runSessionAuditedAction(
      session,
      context.headers,
      {
        action: "bankAccount.reveal",
        target: { id: data.id, type: "bankAccount" },
      },
      async () =>
        await mapUnreadableValue(
          {
            action: "bankAccount.reveal",
            ids: { bankAccountId: data.id },
            path: "revealBankAccount",
            what: "payment details",
          },
          () => revealSavedAccount(data.id)
        )
    );
  });
