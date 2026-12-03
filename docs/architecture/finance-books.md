# Finance: books and posting

The ledger from 1 April 2026: the posting engine, opening balances, year close, posting runs, posting rules, audited figures and the CA workbook. Server code starts in `packages/db/src/ledger/`; schema in `packages/db/src/schema/ledger.ts`.

The CA-facing rules, cutover figures and workbook columns are in [finance-ledger-cutover.md](finance-ledger-cutover.md); this chapter holds how they are built. Overview in [finance-and-programmes.md](finance-and-programmes.md).

## Books

A `posting` is one source action, keyed for idempotency by source, revision and action. It holds recognition entries and cash book movements. `ledger_source_state` is the one books table updated in place.

Book screens keep cached data visible during resyncs and keep the full statement loading guard for audited drift, following the [Zero loading rules](../../.agents/skills/zero-patterns/SKILL.md).

### Immutability

The database refuses UPDATE, DELETE and TRUNCATE on the books tables, except the one-time reversal stamps and actor columns becoming NULL when a login is deleted. Databases built with `drizzle-kit push` (CI E2E, isolated worktrees) have no migrations, so `ensureLedgerTriggers()` installs the triggers with the seeds and on every server start. A reviewed repair switches the guards off for one transaction with `SET LOCAL pi_dash.ledger_maintenance = 'on'`.

Foreign keys into the books are `restrict`, so an event, team or vendor the books name can't be deleted. A user whose requests or payments stand in the books can't be deleted either and must be banned instead, because requests still cascade with their login.

### Posting engine

- Nothing posts before the cutover, and nothing posts into a closed or audited-figures-matched year. A repost after a reversal must bump the source revision.
- A reversal is a mirror posting on the original dates (or the void day). It can't land in a closed year and can't itself be reversed.
- Reference data (the Corpus Fund and fixed-ID heads) is inserted on every server start and in the seeds, not by a migration, because a new enum value can't be used in the transaction that adds it. Without it, posting refuses.

### Opening balances

The CA-confirmed opening document posts for the cutover year only, only when it balances, and once until reversed; a correction reverses and re-enters.

### Year close

Closing posts the year's records first, then needs the year ended, the previous year closed, the cutover opening balances posted, nothing in the year waiting to post, and no open bank line dated in the year, since an open line would be stuck once the year refuses statement actions. Bank statements to the year end, clearing balances and audited figures are warnings only, because the audit finishes months later. Posting takes the year-close lock shared and closing takes it exclusive. Reopening needs a reason and is refused while a later year is closed.

### Funds carry the surplus

There is no year-close posting. Income less expenditure stays in the fund each entry is posted to, so a fund's opening is its fund balance entries plus every earlier year's corpus gifts and surplus, and the next year needs no opening entry. Reopening and posting into a year moves every later year's openings, so a signed-off workbook can drift from a fresh download. The Books summary assumes only the opening balances post to `Fund balance`.

### Book-keeping permissions

Each book-keeping action (opening balances, close, reopen, audited figures, post pending) has its own `finance.*` permission. Finance admins and super admins hold all of them; `admin` does not. These actions are audited with IDs and counts only; amounts, names and reasons stay in the books.

## Posting runs and waiting to post

- A record's own write path queues a per-source posting job after commit, which also posts the sources that depend on it. Bulk paths queue the daily pending sweep instead, which is also the backfill from the cutover.
- Each run compares the rules' result with what stands and reverses and reposts only the part that changed (recognition, cash, settlement). A deleted or no-longer-posting record is reversed.
- A source that can't post waits with a reason, shown on the Books page.
- Bump `INCOME_RULES_VERSION` (`income-rules.ts`) when a rule change should reach already-posted sources: until a clean full run records the new version, runs look at every source.

## Income posting rules

Rules in `packages/db/src/ledger/income-rules.ts` (pure, unit-tested). The rules themselves are section 3 of [finance-ledger-cutover.md](finance-ledger-cutover.md).

- Corpus gifts are capital receipts (founder decision): credited straight to the Corpus Fund, outside the year's surplus; their charges are borne by the General Fund.
- The fee of a hand-recorded gift later linked to a Razorpay payment posts with the payout, like give.do fees.
- A transfer between two bank accounts pairs its two statement lines one-to-one, and the first-marked line posts both legs.
- A classification edit reposts recognition only; a money edit reposts both parts; a reference-only change reposts nothing.

## Expense posting rules

Rules in `packages/db/src/ledger/expense-rules.ts`, run through the same machinery as income. The rules themselves are section 3 of [finance-ledger-cutover.md](finance-ledger-cutover.md).

- Supplier advances (decision): the invoice always comes after payment (`vendor-payments.md`), so each payment is an advance until the invoice clears its own amount.
- Claims payable (founder decision): the books balance on every date, so a debit before approval shows a negative payable, an advance to the claimant.
- A matched debit counts as proof of payment. A request paid partly before the cutover waits.
- Waits about the money reverse what stands, so bank money is never counted twice. Other waits leave it.
- A bank match moves only the cash and settlement parts, never the expense entries.
- Expense entries carry the document's cost centre, frozen at posting like the programme; money movements and income entries carry none. A vendor payment's change check includes its request's event, so changing an event's cost centre, programme or project reposts its requests and their payments.

### Payment proof after approval

A payment screenshot can be added or replaced on an approved, unvoided claim, which queues posting; a replaced screenshot is kept as an attachment. Vendor payments never wait for a screenshot.

### Voiding

Founder decision: anything the books hold is voided, never deleted.

- Voiding needs `requests.void` and a reason. It sets void columns beside the unchanged status, so the status machines stay as they are. Voiding a request voids its payments, and a voided record refuses every further change.
- The posting run reverses what stands, dated the void day. Vouchers stay, marked VOID; their numbers are never reused.

### Audit fee provision

Founder decision: paying the auditor clears the provision, and any excess is expense. Only vendor invoices can be charged to a provision head.

- `allocateProvision` takes invoices in posting-date then ID order, each clearing what is outstanding on its day, so the split never depends on the order the run visits invoices. Related invoices repost together.
- An invoice voided in the year it posted is dropped from the base, so a duplicate gives its share back; the provision can briefly dip below zero within that year, but the year end is right. A void in a later year, or an invoice in a frozen year, stays as it stands.

## Audited figures (year-end true-up)

The CA corrects the year in their own books (depreciation, provisions written back, reclassifications) and signs months later. Founder decision: one annual "Match audited figures" step instead of a general adjustment form. Code: `packages/shared/src/audited-figures.ts`.

- One standing document per ended year, matched (CA name, signing date) or skipped (reason). A correction reverses and re-enters.
- A money account is never adjusted: a difference means records are missing, and posting is refused. A fixed asset carried at less is depreciation. Other asset and liability differences post against a year-end adjustment head. A fund is never adjusted directly; one still differing after the surplus flows needs a transfer between funds with a reason.
- All adjustments sit in the General Fund and post as one balanced posting dated the year's last day, so the next year opens from the audited figures with no entry.
- The previous ended year must be matched or skipped first. The server rereads the books under the year row lock and refuses figures entered against books that changed since the page opened.
- A matched year is frozen: the engine refuses postings dated in it or earlier, and changed records wait. The usual flow: year ends, CA signs, reopen if closed, match, close again.
- Reversal is refused while a later year's figures stand; reversing the opening balances is refused while any stand.

## CA handoff workbook

One XLSX per year, unavailable before FY 2026-27 and until the cutover opening balances are posted. It is read in one repeatable-read transaction, with earlier years summed into brought-forward rows. The donor list needs a donor permission or `finance.view_sensitive`, and donor IDs are masked to the last four characters.

## Audit pack

One ZIP per year for the CA: the workbook, every stored document its rows name, the signed agreements of grants behind the year's income or certificates, and the year's final filings and certificates. Governance documents stay out. Code: `apps/web/src/lib/audit-pack/`.

- It holds full ID numbers and bank details, so it needs `finance.view_sensitive` on top of reading the books, and is rate limited.
- Two steps, so the browser never buffers the ZIP: a prepare call checks everything and returns a short-lived, single-use token, then a native download streams the ZIP. A bare GET starts nothing.
- Tokens, like the rate limiter, live in the server process: this assumes one app instance.
- A slow prepare or object read relies on the server's raised [idle timeout](monorepo.md#production-server); a read that stalls longer is still cut.
- The workbook inside is a fresh copy, so it can differ from one the CA signed; the pack's README says so.
- Documents come from the workbook's own rows, so year boundaries are the workbook's. An object storage doesn't hold is listed as Missing, never a broken ZIP. Some rows (bank statement and settlement files, opening balances, audited figures, refunds, other income) never had a stored file. A receipt issued before PDFs were stored is Missing until it is opened once.
- fflate writes no ZIP64, so a year over 3.5 GiB or 60,000 files is refused.
