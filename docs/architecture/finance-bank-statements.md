# Finance: bank statements and matching

Bank statement imports, matching credits to settlements, contributions and give.do payouts, and matching debits to reimbursements, vendor payments and bank charges. Code starts in `apps/web/src/lib/bank-statement/`; the credit rules are in `match.ts`, the debit rules in `debit-match.ts`.

Overview in [finance-and-programmes.md](finance-and-programmes.md); the records being matched in [finance-income.md](finance-income.md) and [vendor-payments.md](vendor-payments.md); posting in [finance-books.md](finance-books.md).

## Bank statement lines and matching

### Import

- Imports reuse the income importer's flow, retention and keyed hashes. Narrations are masked for PAN and Aadhaar shapes before storage.
- A keyed hash of the line's facts and its occurrence is unique per account, so overlapping uploads never duplicate. Deleting a line frees its hash, so the file can be imported again.
- Lines keep file order, oldest first, so the last line gives the closing balance.
- Only lines from the cutover count towards review and the summary. Earlier lines are outside the books but can still be matched, ignored or recorded as donations as evidence.
- A line ever allocated, posted or in a closed year can't be deleted.
- A closed year takes no new lines and no match, ignore or unmatch of its lines: an import with a line in it is refused whole. Statement writes share the year-close lock.

### Credit matching

A credit is matched whole, to one settlement, one contribution, or a kind (give.do payout, transfer). Only exact evidence (UTR and net amount for a settlement, equal references for a direct contribution) matches automatically; everything else is a suggestion, and a turned-down suggestion is remembered.

A line never creates a donation on its own: "Record as donation" saves a contribution and the match together and needs `donors.manage` as well.

## Bank debit matching and bank charges

Each debit is linked to what it paid: approved reimbursements, approved vendor payments, bank charges, a tax payment, or a transfer. From the cutover a match corrects the books (account and date follow the bank); before it, a match is evidence only, and only pre-cutover debits can be ignored.

- `statement_allocation` links a line to documents, not movements, because movements are reposted at every revision; the engine derives `movement_allocation` from it. Unmatched allocations are released, never deleted.
- Debits are never matched automatically. The server re-plans under the statement line lock and refuses anything no longer approved, voided or already paid.
- A record a live allocation pays can't be voided, deleted, rejected or reset. Matches touching a closed or matched year are refused.
- Actions are audited with IDs and counts only.
