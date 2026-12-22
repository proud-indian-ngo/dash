# Finance: receipts and the donations return

Donor records in [finance-income.md](finance-income.md); overview in [finance-and-programmes.md](finance-and-programmes.md).

## Donation receipts and numbering

Rules start in `packages/shared/src/receipts.ts`. Receipts have no ledger effect.

### Which gifts are receipted

Razorpay Payment Pages and give.do send their own 80G receipts, give.do under the trust's registration. So the dashboard receipts direct gifts (UPI, NEFT, cheque, cash) received from 1 April 2026 (founder decision). In-kind gifts are not receipted.

Razorpay sends no receipt for an order the dashboard created. So a gift marked `dashboard_order` (a [Gift a Smile](gift-a-smile.md) Basket) is receipted like a direct gift, issued by the system when the import records it (owner decision).

A gift whose party holds an active intermediary role is never receipted, whatever its other roles (founder decision). An intermediary is a platform passing on others' money, such as Goodera's CSR funds. A live receipt issued before the role was added stays, and its automatic send still goes, so finance voids it within the one-hour window.

The 80G line is left out when the gift is excluded, the donor opted out, or cash is above ₹2,000. The receipt then says no deduction certificate is issued.

### Issue and numbering

Each gift has one live receipt. A server-only snapshot freezes what the PDF prints, and automatic jobs never replace a receipt, voided ones included. Existing gifts aren't backfilled automatically.

Numbering is one gap-free series per financial year of the issue date. The number comes from a locked counter row in the issuing transaction, so a rollback gives the number back; a Postgres `SEQUENCE` would skip.

Voiding keeps the number. Issuing refuses when the signature can't be read, since a number can't be given back.

### Stored PDF

The PDF is rendered once after issue, stored in R2 with its SHA-256 and served from then on, so later template changes never alter an issued receipt.

- **Racing renders.** Each render goes to its own random key and the first one recorded wins. Racing stores (the issue job and a download, perhaps on different builds) therefore all serve one file.
- **Hash check.** Every serve checks the hash, and a missing object is put back only if a fresh render matches it.
- **Void.** A voided receipt is rendered afresh with the VOID marker; the stored original stays.

Stored PDFs carry the donor's full ID but are not encrypted. Their keys are random, never derived from the receipt ID or the hash the verify page shows. The bucket must not be publicly readable ([Private media cutover](../upgrade-notes.md#private-media-cutover)). Every authenticated PDF fetch, including the viewer, is audited as a download because it carries the donor's full ID.

Each receipt freezes the signature key at issue, so a replaced signature never changes issued receipts, and R2 cleanup counts both. No rule found requires a signature on the trust's own receipt (CA to confirm). It is there because donors and reviewers expect one, and proves nothing on its own.

### Verification QR

The QR opens a public page saying whether Proud Indian issued the receipt and whether it was voided. It shows what a forger would change: amount, mode, the 80G line, the trust's PAN and URN. The donor appears only as initials, so a leaked link shows little.

Refunds aren't shown. A receipted gift that is refunded keeps its receipt and is flagged for finance ([refunds](finance-income.md#refunds)).

The link is an HMAC of the receipt ID under a key derived from `DATA_ENCRYPTION_KEY`, on the `APP_URL` origin. Both are printed on paper for good: the key never changes, and the origin must keep serving or redirecting `/verify/r/*`.

The page can check a PDF copy against the stored hash in the browser, so the file never leaves the device. Any re-save fails it, so it reports a different file, not a forgery.

Rejected alternative: digitally signing the PDF. A printed copy loses the signature and a self-signed one shows as untrusted, while the QR survives printing.

### Delivery

Receipts are issued now and sent later (founder decision). A receipt goes only to the donor it was issued to. A gift with a live receipt can't change its donor or anything else the receipt printed or decided; void it first. Every send refuses if the gift's donor still differs.

#### Automatic send

An automatic receipt is numbered and stored at once, so finance can check it, but goes to the donor only after a one-hour cooling-off window. Receipts issued by hand never send on their own.

The automatic send is skipped when recorded refunds cover the gift by then. The refund is flagged as after the receipt, so finance voids it.

The automatic send uses email when the donor has an address, otherwise WhatsApp. A suppressed address, an email failure or missing email setup doesn't fall back to WhatsApp.

#### Sends by finance

"Send now" moves the scheduled time to now and queues the same job. Both copies use the same email and WhatsApp idempotency keys, so they can't deliver twice. A WhatsApp attempt Meta refused isn't retried under that key, so finance uses "Send on WhatsApp".

Manual email and WhatsApp sends never touch the automatic send. If one goes, the automatic job finds the receipt delivered; if it fails, the automatic send still goes. A click within seconds of the automatic send can deliver twice.

#### WhatsApp

A WhatsApp retry whose earlier attempt Meta accepted counts as sent.

Until Meta approves the `donation_receipt` document template, a Cloud API send stops before uploading the PDF. Template submission needs a synthetic PDF's resumable-upload handle (`--document-header-handle`), distinct from a runtime media ID.

## Donations return (Form 113/114)

Form 113 (Income-tax Act 2025, formerly Form 10BD) is due by 31 May 2027 for FY 2026-27. Form 114 certificates (formerly 10BE) are generated by the portal afterwards and are due to donors by 31 May. Gifts before 1 April 2026 were filed outside the dashboard.

Rules, codes and columns live in `packages/shared/src/donations-return.ts`, shared by the readiness page, the "Missing donor details" stat and the export.

### Inclusion rules

Every received gift of the year is a candidate, any channel (give.do gifts go in under each real donor). The rules apply in order:

1. Waiting: status `pending`.
2. Excluded: reversed, fully refunded, foreign currency, in kind (CA to confirm), cash above ₹2,000 per donation, marked Exclude, or from an opted-out donor. In kind and cash are judged by channel as well as mode.
3. In the return, ready unless blocked by a platform such as GiveIndia recorded as donor, or a donor without a name, address (line 1 and PIN) or valid ID.

A partly refunded gift is reported at its net amount (CA to confirm).

### Readiness page and export

CSR gifts are listed for the CA to decide. The CA's file reveals identifiers in bulk, so it is audited. The 80G registration (URN, date, section code) is entered in Settings, never seeded.

The portal upload file comes only from recording a filing, so every uploaded row is tracked. It has one row per donor, donation type and mode, and each cash gift is its own row. Voluntary and CSR map to "Specific grant", matching the FY 2025-26 filing. The official Form 113 template could not be verified, so columns follow the FY 2025-26 Form 10BD.

The portal file keeps exact values (no spreadsheet apostrophes), so its serializer rejects every formula-leading cell before a filing is stored. This backstop covers old donor data and the editable registration fields.

### Filings (Form 113)

Tables are in the `private` schema and read through server functions.

Recording a filing freezes the ready gifts not already filed, with each row's details and the exact upload file. The gift is the link's key, so no gift is ever in two live filings, of any year. A discarded filing frees its gifts but its number stays used. The required Pre-Acknowledgement Number column is always empty.

Filed rows never change, and a filed gift's reported fields can't be edited. Refunds and reversals still happen; each filing lists rows whose gifts changed since filing as needing a portal revision. Open: revisions (modify or delete rows, quoting the certificate number) are not built.

### Form 114 certificates

Finance uploads the portal's ZIP or PDFs against a submitted filing, and no certificate is emailed until confirmed.

#### Matching and confirming

Each PDF's text is matched to a row by the labelled donor ID, amount and name, with donation type and mode breaking ties. The ID must have at least eight characters and never be part of another number. ZIP file names are never used.

Two cash rows of one donor and amount can't be told apart, so finance assigns those by hand. Only unique PAN matches can be bulk-confirmed; other ID types and manual assignments need individual review.

#### Refusals and storage

A certificate carrying another filing's certificate number or another tax year is refused. Rows are inserted before files are written to R2, and written files are deleted if the insert fails.

#### Emailing

The job sends only while the certificate carries its request, under a Resend idempotency key, so a certificate is never emailed twice by accident. A send stuck over an hour is requeued under its own request for the same reason. The send time is recorded only when Resend accepts it. Donors without a usable address are listed for sending by hand.

### Verify on the portal before relying on it

- The Form 113 template: columns, order and code lists in `donations-return.ts`, including the ID codes (`RETURN_ID_CODES`). Check before each upload.
- The certificate layout `certificate-parser.ts` assumes, all as extractable text:
  - the certificate's own number after an "Acknowledgement Number" label
  - the donor's ID after "Unique Identification Number"
  - the amount after a label starting "Amount"
  - the donor's name after its label
