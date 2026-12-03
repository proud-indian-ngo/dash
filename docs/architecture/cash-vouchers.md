# Cash vouchers

> **Load when**: cash voucher, `generate-cash-voucher`, `VOUCHER_ORG_*`, cash-voucher limit, voucher payee, signed voucher copy, payee signature.
> **Related**: `pdf.md` (rendering), `reimbursements.md`, `finance-books.md` ("Voiding")

A cash voucher stands in for a bill on a reimbursement line paid in cash where no invoice is possible, such as a labourer paid for a one-time job. Users opt in per line item; vouchers generate on approval.

## Limit

- The limit is capped at ₹10,000 because cash above it paid to one person in a day does not count as spending on the trust's objects. A missing or invalid stored value falls back to the default (`packages/shared/src/cash-voucher.ts`), so it can never exceed the cap.
- Mutators and the job read the limit from the database inside the transaction. If the limit changes between load and save, the server drops a no-longer-eligible opt-in rather than refusing.
- Lowering the limit never touches existing vouchers.

## Payee

- The name must be in Latin script (IAST allowed), because the voucher fonts cannot print other scripts.
- "Paid to the claimant" stores a null payee and the payload carries `payeeIsClaimant` explicitly, so a missing name is a choice. The voucher then prints the current claimant, so the payee follows a claimant change.
- With no payee stored, the voucher prints the claimant's profile mobile, read at render time; a later profile change does not regenerate. Content decisions live in `packages/jobs/src/handlers/voucher-render-check.ts`.

## Payee signature

The payee can sign on the volunteer's phone instead of paper, while the request is pending or rejected. What the dialog shows is frozen when it opens. Without a signature, the payee signs the printed voucher.

`reimbursement.collectPayeeSignature`:

- locks the request row and re-checks status and void, so approval cannot slip in;
- compares the facts the client signed against with the item and refuses any difference; the server then writes the stored statement itself;
- claims the PNG with a content check of size and PNG header limits before decoding, which blocks small PNGs that inflate to gigabytes, since jobs run in the web process;
- writes a history note keeping the attachment, line item and statement, so the statement outlives later edits.

The pad stores strokes as fractions of its size so rotation or resize redraws them, and opts out of touch scrolling and drawer swipes.

## Signed copy

A signed copy can be uploaded on an approved request without reopening the claim. `replacesAttachmentId` must match, so two uploads cannot race. A replaced copy stays among the attachments as evidence.

## Edits and staleness

`reimbursement.update` deletes and re-inserts line items; `planVoucherFields` decides what survives.

- A voucher survives when everything it prints is unchanged and its file is still attached under the same id and key; the signed copy is checked the same way. Its opt-in and payee are then kept even if the limit has since dropped.
- Otherwise the links are dropped (files stay as attachments) and the item is treated as new. Ticking or unticking "paid to the claimant" counts as a payee change.
- The payee signature follows the same rule independently. When stale it is cleared, the PNG stays as evidence, and an approved request queues a fresh voucher.
- `update` takes the same row lock as signature collection, so a signature collected meanwhile is not wiped.
- Regenerating a voucher unlinks the signed copy (signed against the old number) but keeps the payee signature. A claimant change unlinks every voucher and signed copy but keeps the payee signature, as its statement names neither voucher nor claimant.

## Generation

- A missing, oversized or invalid payee signature PNG prints the empty box and is logged; other storage errors throw so the job retries.
- The commit links the PDF only if the item still holds what was rendered; otherwise the PDF is discarded and the newer job wins. If only the signature changed, nothing else queued a job, so it re-queues itself.
- The queue's `stately` policy keeps one queued and one running job per item. pg-boss cannot change an existing queue's policy, so an older deployment keeps `standard` until the queue is recreated. Duplicates there are harmless because of the commit check, but each draws a number, so voucher numbers can have gaps.

## Voided reimbursements

A voided reimbursement keeps its vouchers, signed copies and their numbers (`voucher_seq` never reissues). Regenerate and upload are not offered, and the job makes no voucher for a voided request.
