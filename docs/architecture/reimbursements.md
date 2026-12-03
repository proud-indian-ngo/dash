# Reimbursements

> **Load when**: reimbursement lifecycle, lead approval, approve, reject, reset, void, edits after approval, `requests.*` permissions, saved bank accounts, UPI payout, claim for others, advance payments, financial-year export.
> **Related**: `finance-and-programmes.md` (Charged to), `cash-vouchers.md`, `finance-books.md`, `finance-bank-statements.md`, `file-uploads.md`, `audit-log.md`

A reimbursement repays someone who spent their own money on Proud Indian's work. The lead of the programme it is charged to approves it first ([approval policy](finance-and-programmes.md#approval-policy)). Finance then pays the claimant outside the dashboard, by bank transfer or UPI, and approves the request with the payment screenshot. Approval therefore means "paid": there is no separate paid status.

## Statuses and transitions

Mutators live in `packages/zero/src/mutators/reimbursement.ts`. Voiding is a flag beside the unchanged status.

- Finance can approve without the lead, with a reason, but never as the lead's own approver, the claimant or the creator.
- Reset, reject from approved and void are refused while a bank debit is matched; unmatch the line first ([bank statements](finance-bank-statements.md)).
- Void is offered only once the request is in the books; an unposted request is deleted instead ([Voiding](finance-books.md)). Every mutator refuses a voided request.
- While pending, an edit that changes a line or Charged to clears the lead's approval.
- Each transition writes a history row and queues posting; the books post, repost or reverse it ("Expense posting rules" in [finance-books.md](finance-books.md)).
- Creating with an existing ID is refused: server creates serialize by table and ID before checking existence, so a duplicate fails before payout, children, history or tasks change. This covers advances, vendor payments and their transactions too; the optimistic client checks only its local rows.
- `requests.edit_all_statuses` is left out of both admin roles, so by default only `super_admin` holds it.

### Edits after approval

- Editing an approved request queues vouchers for opted-in items that are new, changed or still lack one, as approval would. An edit after posting reverses and reposts the request.
- Payee signatures survive an edit that drops their file; an item changed after signing loses its signature ([cash-vouchers.md](cash-vouchers.md)).
- Adding or replacing the payment screenshot on an approved request is a separate action ("Payment proof after approval" in [finance-books.md](finance-books.md)).

## Payouts: bank accounts and UPI

- Custom 8 or 9 digit UPI numbers are refused because they look like account numbers (`packages/shared/src/payout-account.ts`).
- Account numbers and UPI handles are each unique per person. They are stored encrypted, so the server checks by decrypting the person's other entries under a per-person advisory lock; the form can't. Entries can't be edited; delete and add again. Nobody manages another person's entries.

### What a request stores

A request copies the chosen entry's details, so later changes to the saved entry don't touch existing requests. The client sends only the entry's ID and the server decrypts and re-encrypts the copy (`packages/zero/src/mutators/claimant.ts`).

- Only the claimant's edit changes the payout. Anyone else's edit keeps the stored details, except a `requests.edit_all_statuses` holder correcting a claimant's mistake, who must pick one of the claimant's saved accounts by hand. Advance payments follow the same rule.
- An edit sends a payee only when it changed in the form. A stored payee no longer among the saved entries is replaced by the one the picker shows.
- The claimant is read under the row lock, so an edit racing "Change claimant" can't set the new claimant's payout.

### Storage, reveal and audit

- Account numbers and UPI IDs, on saved entries and on requests, are stored only AES-GCM encrypted, each bound to its table, field and row. Masked companions sit beside them in clear. All of it is read and written on the server in `packages/db/src/queries/payouts.ts`.
- Encrypted columns never sync. A reimbursement's payee isn't synced at all, even masked, because programme leads can see the request; the claimant and `requests.view_all` holders read it masked through a server function.
- Saving an entry sends the typed values once, to the server mutator; the optimistic row holds only the masked parts.
- Full values come only from an audited Reveal (`apps/web/src/functions/reimbursement-payout.ts`): a saved entry by its owner, a request's payee by the claimant and those who pay it.
- Rows from before encryption are encrypted on start; copying or revealing a row the backfill hasn't reached seals it first ([upgrade notes](../upgrade-notes.md#payee-encryption)).
- Audit metadata records only changed field names, never values ([audit-log.md](audit-log.md)).

## Claim for others

- `created_by` records who raised the request; `user_id` is the claimant, who sees it, is notified and is paid into one of their saved entries. A claimant with nothing saved can't be claimed for.
- Changing the claimant checks the previous claimant, so two changes can't race. The payout becomes one of the new claimant's saved entries.
- Vouchers print the claimant, so a claimant change unlinks every voucher and signed copy (the files stay as attachments), and an approved request queues fresh ones. A posted request is reversed and reposted, because the payout memo names the claimant.

## Charged to

New event references on reimbursements and vendor payments require event visibility, the event's programme lead, `finance.manage`, or both `requests.approve` and `requests.view_all`. Existing references survive membership loss when editing; they do not grant access to private event details. See "Expense Charged to" in [finance-and-programmes.md](finance-and-programmes.md).

## Advance payments

Advance payments are discontinued. Existing records stay as history, can still be edited, approved or rejected, and never post to the books. Nothing in the UI creates one. A replaced or reset advance screenshot is deleted rather than kept.

## Financial-year export

Data in `apps/web/src/lib/server/financial-export.ts`.

- Reimbursements are picked by expense date, advances by submission date and vendor payments by invoice date. Vendor payment files and payout details are left out.
- Attachments are preflighted before the response, then streamed one at a time.
- The export is not audited: it is a GET route outside `runSessionAuditedAction`.
- Gotchas: voided requests are included with their unchanged status and no void column. "Created By" is the claimant's name, not `created_by`.

## Notifications

Delivery is described in [notifications.md](notifications.md).

- A request waiting for a lead notifies that lead; otherwise it notifies every `requests.approve` holder. The daily reminder for requests waiting 3+ days follows the same rule.
- Void notifies no one. Reset, edits, claimant and Charged to changes notify only a lead the request now waits for. A claimant change also notifies the new and previous claimant.
- Every message reuses the `request_submitted`, `request_not_approved` and `requests_awaiting_approval` WhatsApp templates; vendor payments follow the same rules. Advance payments still send their own jobs.
