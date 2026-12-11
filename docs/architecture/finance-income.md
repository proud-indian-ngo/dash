# Finance: donors and income

Overview and decisions in [finance-and-programmes.md](finance-and-programmes.md); bank lines in [finance-bank-statements.md](finance-bank-statements.md); how income posts in [finance-books.md](finance-books.md).

## Parties and donors

- Contact details, ID numbers, bank accounts and collection events live in the `private` Postgres schema, outside zero-cache's publication, so they never replicate. Identifiers are AES-GCM encrypted. Revealing a full identifier is audited although it is a read.
- Donor reads and updates refuse a party without an active directory role, matching the Zero party queries. A vendor-only party follows vendor access, never donor permissions.
- Names and address fields that can enter Form 113 cannot begin with a spreadsheet formula prefix (`=`, `+`, `-`, `@`). The donor form, CSV imports and Razorpay notes share this rule.
- Deleting a donor is refused while a gift names the party as giver or platform, or a project or grant names it as sponsor, intermediary or grantor. A party with another role, such as vendor, loses only its directory roles. Otherwise its private details and collection events go with it, unless a login, ledger entry, receipt or return points at it.

### Collection records (DPDP)

`private.collection_event` records why and how we hold a donor's details, the evidence section 6(10) puts on us. Every donor has at least one, all on basis 7(a). `notice_version` names our notice only when the donor saw it: a Razorpay payment made after `RAZORPAY_NOTICE.shownFrom` records the version of the privacy item in the Payment Page's terms. Changing that wording on Razorpay needs a new version and time in code, or later donors are recorded against the old text.

The dashboard sends donors receipts, and a Gift a Smile donor the confirmation or refund notice of their own payment, on WhatsApp as well only when the donor ticked it on a notice that says so ([Gift a Smile](gift-a-smile.md#checkout)). The one note after the Gift a Smile handover is neither: it goes only to a donor whose accepted notice version says it will come, and who has not used the opt-out link ([handover](gift-a-smile.md#close-buying-and-handover)). A Gift a Smile checkout records the wishlist notice version the donor accepted, on the Basket and on the collection event (channel `gift_a_smile_checkout`). A feature that sends donors appeals or updates needs its own recorded consent, separate from the details given for a receipt, and a withdrawal that stops the messages.

### Tax certificate opt-out

An opted-out donor is left out of the return and never chased for an ID, but still needs a name and address, because a gift without them counts as anonymous for tax (section 115BBC and its successor). Per gift, `deduction_eligible` can follow the donor, include or exclude (Exclude needs a reason). Include beats the opt-out but never the legal exclusions.

## Contributions and other income

Rules in `packages/shared/src/income.ts` and its neighbours.

- A contribution's party must hold an active donor, sponsor, grantor or intermediary role. Platform intermediaries such as GiveIndia are never the giver unless they also hold a giving role. Gifts from a party with an active intermediary role are never receipted ([receipts](finance-receipts-and-returns.md#donation-receipts-and-numbering)).
- "Received" means `received` or `receipted`, and net received subtracts refunds. The stats, a donor's giving and "Missing donor details" share these definitions.
- Only a corpus gift goes to the Corpus Fund, and a corpus gift always does; the books enforce this even when an older record names the wrong fund. Existing records are held to donation-type rules only when saved.
- Changing the Razorpay clearing account after go-live is a migration: earlier unsettled gifts stay in the old account and must be moved first.
- Once a refund is recorded, a processed settlement has paid the gift out, or a bank line is matched, the amount, donor, date, account and channel are fixed and the gift can't be deleted. A gift with any receipt, voided included, can't be deleted.
- `other_income` never enters donation filings.

## Imports

The uploaded file is never stored, only its SHA-256. `private.external_identity` records each provider's external ID once, with the contribution it became and a payload hash. Code in `apps/web/src/lib/income-import/`.

### CSV imports

- Rows are classified at review and again inside the import transaction. A known identity with the same payload links; a changed payload is a conflict, never overwritten. Without an external ID column a fingerprint (date, amount, donor name, reference) stands in, so two identical gifts without a reference become one.
- A donor is picked automatically only on an exact stored identifier (narrowed by ID type and last four characters, then decrypted; there is no blind index). Email, phone or name matches and shared identifiers are only proposals, and undecided rows are skipped. A candidate whose ID of the same type differs is never proposed. Accepting an existing donor fills only its empty fields.
- The Donor type column stays out of the payload hash, so re-uploading a file with the column added links rather than conflicts.
- Rows are validated against the donor form's rules at review, so an importable row can't fail at save.
- A run is one transaction under an advisory lock shared with retention and payout imports. Retrying reprocesses only unfinished rows.
- Audit rows carry counts only. Errors pass through `apps/web/src/lib/safe-errors.ts`, because a query error's message carries row cells.

### give.do CSV

- Non-INR rows are refused, because FCRA is not activated.
- Every run records the GiveIndia intermediary as "Through" on each gift.
- Open: recurring give.do donations get no special handling.

### Import hashes and the key

Row hashes, payload hashes and fingerprint IDs are HMAC-SHA256 under a key derived from `DATA_ENCRYPTION_KEY` (outside production, `BETTER_AUTH_SECRET` while it is unset). Changing the key changes every new hash: re-uploads without external IDs are no longer recognised, and rows with external IDs show as conflicts. Treat the key as fixed once imports exist; re-hashing is not built.

### Import retention

The daily retention job never touches pending or held rows, contributions, identities or collection events. Razorpay rows start their retention clock only once they reach an outcome.

## Razorpay ingestion

The key prefix gives the mode (`live` or `test`), used as the identity's provider account so live and test IDs never mix. A test key on a production server is refused everywhere: deliveries are acknowledged and logged, nothing is stored. Code: `apps/web/src/lib/razorpay/`.

The Razorpay account takes only donations (founder), so every captured payment is treated as one. A payment for a Gift a Smile order takes its donor from the Basket instead of the payment's notes ([checkout](gift-a-smile.md#checkout)).

### Webhook and sync

- Staging keeps allow-listed payment fields only (no card, bank or VPA) and only the configured notes keys. Decision: a notes key added later can't be read from payments staged before it.
- A redelivery is found by payment ID or external identity, which survives retention, so a payment is never staged twice.
- The sync job classifies with the CSV rules. An exact PAN match or a new donor imports at once; other matches and possible duplicates wait for review. A name alone is proposed only for a payment without PAN, email or phone. A payment refunded since capture is recorded and its refunds apply separately.
- Webhooks and jobs are outside the audit ledger.

### Reconcile and backfill

Reconcile re-syncs stuck payments, then walks India days through a paced client and sends every payment, refund and settlement through the webhook's path, so nothing is counted twice. Decision: "Sync now" and "Import past payments" in Settings replace a backfill CLI, so nobody needs a shell on production.

### Refunds

- Only processed refunds count. The dashboard issues refunds for Gift a Smile only: the automatic refund of a Wish someone else took ([checkout](gift-a-smile.md#checkout)) and the refunds finance starts there ([needs attention](gift-a-smile.md#needs-attention-and-refunds)). Each reaches the contribution like any other, through `refund.processed`. Refunds of other gifts are not built.
- Each refund is an external identity, so reapplying is a no-op and a different amount is flagged.
- A full refund turns a `received` or `pending` gift `refunded`; a partial refund is derived, not a status. A `receipted` gift keeps its status and the refund is flagged.
- Decision: a refund whose payment isn't a contribution yet waits indefinitely and is applied by the transaction that creates it.

### Settlements

- Decision: the unique (provider, mode, settlement ID) is the identity; no `external_identity` row. Recon notes are never stored.
- Razorpay settlements come from the API only, and only once final. Unlinked lines are linked when their contribution is created. A differing fee is flagged, never written over.
- "Awaiting settlement" is computed line by line: the net of every Razorpay gift of the server's mode with no processed settlement line, less its unsettled refunds.

## give.do payout XLSX

Code: `apps/web/src/lib/give-do-payout/`.

- Each file has one UTR; gross must equal charges plus payable and the two sheets must agree. It records a processed settlement with the UTR as ID. Settled on defaults to the upload date, since the workbook has none.
- Unknown donations can be imported in the same run; otherwise their items stay unlinked until a later give.do CSV import.
- Payout evidence fills a zero contribution fee; a different fee is flagged. A repeated UTR never rewrites its settlement.
- Fixtures are synthetic. Never use a donor export.

## Reached bank filter

Reached bank is derived, never stored, and shown only to finance. Yes: a processed settlement payment item (even before its bank line is matched) or a matched bank line. Not yet: an unsettled gateway gift or an unmatched direct gift. Not applicable: in kind, or cash without an account.
