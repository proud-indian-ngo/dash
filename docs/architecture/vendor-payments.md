# Vendor payments

> **Load when**: vendor payment, VP, `vendorPayment`, lead approval, status state machine, invoice or no-invoice approval, payment recording, vendor details, bank-account reveal.
> **Related**: `authorization.md`, `finance-books.md` (expense posting), `finance-bank-statements.md` (debit matching)

A vendor payment (VP) is approved twice: first the payment, then the invoice. The rule: no payment before approval, and the invoice comes only after payment.

## Statuses

```
pending → approved → partially_paid → paid → invoice_pending → completed
  │                      │               │          │
  └→ rejected            └→ paid ────────┘          └→ paid (rejection reverts)
```

- Stale-request reminders count unpaid requests from approval and invoices from the request's last update, since submission time isn't stored.
- Server mutations lock the parent before reading status, lines or payment totals, and hold it through their writes and status recalculation. This serializes creates, reviews, edits, deletes, voids and invoice changes across clients. Bank-match checks precede payment-row writes.

## Payment phase

- The programme lead's approval step covers only the request, not payments or the invoice ([approval policy](finance-and-programmes.md#approval-policy)).
- Approvers are warned when the vendor is a trustee or a party a trustee declared ([declarations](governance-compliance.md#declarations-of-interests)).
- Approval recalculates status, so a request already holding approved payments lands on `partially_paid` or `paid`.
- Reject is refused once any payment is approved. Reset to pending is refused while the request has invoice data or any non-rejected payment.
- An admin's payment is auto-approved, except on their own request. Nobody approves a request or a payment on it that they raised. Both relax while one person handles finance ([finance-and-programmes.md](finance-and-programmes.md)).
- The request's owner cannot change a payment someone else recorded. Reviewed payments are immutable; void and rerecord one that has reached the books.

## Invoice phase

- The no-invoice kind covers rent, statutory payments and similar. A check constraint forbids an invoice number with a no-invoice reason.
- Open: `invoiceDetailsSchema` accepts a missing `kind` as `"invoice"` for older clients; remove the shim after the next release.
- `invoice_date` is stored as UTC midnight of the calendar day so the day never shifts. A request falls in the financial year of `invoice_date`.
- Editing within the same kind keeps a completed request completed. Changing kind sends it back to `invoice_pending`.

## Charging a line to a provision (audit fee)

The auditor is paid the year after the CA provides for the fee (`Audit fees payable`), so when approving the invoice finance can charge a line to the provision instead of the category's expense.

- An edit keeps the choice, even when the amount changes, because a completed invoice cannot be approved again. Changing the line's category or removing the line clears it.
- The books clear the provision by what is outstanding on the invoice's day and post the rest under `Audit fees`. Allocation across invoices: "Audit fee provision" in `finance-books.md`.

## Voiding

Once the books hold a request or payment, it is voided, not deleted ("Voiding" in `finance-books.md`). Voiding a request reverses the invoice expense and each payment on the void day. A voided payment stops counting as paid, so the request may drop to `partially_paid` and an accepted invoice waits in the books until payments cover it again.

## Vendor details

A vendor is a party with the `vendor` role. The synced `vendor` row holds only name, GSTIN and approval status. Contact details, PAN and bank account are in the server-only `private` schema and never reach Zero. Access rules live in `apps/web/src/lib/vendor-access.ts`.

- A new account number or IFSC for an approved vendor needs `vendors.approve`, since approval covers where the vendor is paid. Paying never rechecks the vendor's status, so resetting it to pending would not hold back a payout.
- Approval notifications are skipped when the creator's account has been deleted.
- Deleting a vendor whose party has another active role (such as donor) removes only the vendor row, role and bank accounts. A donor save renames the matching vendor row.
- Saves of one party serialise on `pg_advisory_xact_lock(hashtext(id))` before any row lock. The lock order is at the top of `packages/db/src/queries/vendor-party.ts`.
