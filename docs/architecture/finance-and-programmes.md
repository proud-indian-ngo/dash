# Finance and programmes

> **Load when**: finance overview, programmes, projects, funds, main bank account, account heads, Charged to, approval policy, programme lead approval, cost centres, budgets, outcomes, volunteer hour value, deferred finance work, FCRA, retention.
> **Related**: `authorization.md`, `data-layer.md`, `reimbursements.md`, `vendor-payments.md`, `cash-vouchers.md`

The dashboard keeps the trust's operational financial record year-round, organised by programme: expenses, income, donors, receipts and a single-entry set of books. The CA keeps the statutory books and takes year-end exports from the dashboard. The ledger starts at the cutover, 1 April 2026.

| Chapter | Covers |
|---|---|
| This one | Decisions, dimensions, Charged to, approval policy, cost centres, budgets, outcomes, deferred work, data protection |
| [reimbursements.md](reimbursements.md) | Reimbursements, payouts, claim for others, advance payments, financial-year export |
| [finance-income.md](finance-income.md) | Donors, income, imports, Razorpay, give.do payouts, Reached bank |
| [finance-grants.md](finance-grants.md) | Grant agreements, tranches, grant budgets, utilisation |
| [finance-bank-statements.md](finance-bank-statements.md) | Bank statement lines, credit and debit matching, bank charges |
| [finance-books.md](finance-books.md) | Ledger, posting, opening balances, year close, audited figures, CA workbook |
| [finance-receipts-and-returns.md](finance-receipts-and-returns.md) | Donation receipts, donations return (Form 113/114) |
| [finance-ledger-cutover.md](finance-ledger-cutover.md) | The CA contract: cutover, opening figures, plain-language posting rules, CA questions, workbook columns |

The founder confirmed the rules marked "founder decision"; the CA may still review any of them.

## Core decisions

| Decision | Choice | Why |
|---|---|---|
| Role of the dashboard | Operational sub-ledger and donor CRM. The CA keeps the statutory books from the dashboard's exports | The CA consolidates once a year |
| Books | Two append-only single-entry books linked by a posting: recognition (income, expense, asset, liability, fund effects) and account movements (money in and out). Never summed together | One `direction` can't mean both "we spent" and "money left the bank" |
| Top-level unit | Programme by cause, with optional time-boxed projects; teams are volunteer groups and never carry money | Matches how the trust and its grants report |
| Money | `bigint` paise, converted only at presentation and export | `integer` tops out near ₹2.1 crore |
| Fiscal calendar | April to March; only the year closes | Founder decision |
| Dates | Economic, posting and bank value dates are separate Asia/Kolkata dates | Receipt and payment dates are statutory facts |
| Parties | One `party` per person or organisation; contact, ID and bank data server-only | One DPDP trail per person |
| Corrections | Never update or delete a posting; reverse and repost | Append-only books |
| Finance roles | Treasurer duties are permissions every finance admin holds; no Treasurer role | A user has one role |
| Advance payments | Discontinued; existing records are history and never post | Founder decision |
| Engagement money | Corporate and Goodera money is a donation, never fee income | The audited statements show all income as donations |
| TDS, GST, cash | The trust deducts no TDS, is not GST-registered and keeps no cash | Founder answers |
| give.do | Collection intermediary; each give.do donor is our donor in our Form 113 | give.do receipts under the trust's 80G |
| CA handoff | XLSX only, dashboard head names, no Tally XML | CA preference |

## Dimensions

Schema in `packages/db/src/schema/finance-dimensions.ts`.

- The seeded "Unallocated" programme holds backfilled records for finance to clear; pickers never offer it for a new pick.
- Funds, accounts, account heads and cost centres are deactivated, never deleted, and edit forms keep a retired option visible as inactive. The General Fund can't be deactivated; the restricted Corpus Fund is reference data.
- A fixed deposit account never takes donations or statement imports.

### Main bank account

At most one active bank account is marked main. An expense payment with no matched bank debit leaves the account its standing posting already used, else the main account, else the only active bank account. With several and none marked, the expense waits.

### Account heads

- Each expense category has its own head under `Expenses`, ensured on server start, in the seeds and during posting. Renaming a category doesn't rename its head. A category pointed at an asset head posts an asset; there is no screen for that.
- A parent head has the same type. A reference head, or any head with entries or sub-heads, can't change type; a reference head or one with entries can't be deactivated.

## Expense "Charged to"

Every reimbursement and vendor payment records which work it served, independent of its expense category: an event (its programme and project), a programme with an optional project (ongoing costs such as rent), or the organisation (admin costs). Advance payments carry none.

- Every consumer derives the programme through `expenseProgrammeOf` (`packages/shared/src/expense-charge.ts`), so tables, filters, charts, exports and posting agree.
- An unsaved session of a series has no row, so a claim for it goes on the series.
- An event's project is finance-only: only `finance.manage` sees or sets it, and saves by anyone else keep it. Moving an event to another programme clears it unless finance names one under the new programme; a move by someone outside finance notifies finance. A project that events name can't change programme. Changing an event's project after posting reposts its claims and vendor payments; a closed year keeps what stands.
- The claimant picks the target while pending. Finance can change it later, never on a rejected or posted request or on their own.

## Approval policy

The lead of the programme a reimbursement or vendor payment is charged to approves it first; finance then approves and pays it. There is no amount threshold (founder decision). `leadApproverOf` (`packages/shared/src/approval-policy.ts`) holds the rule for mutators, screens and the reminder job.

- No lead step when the request is charged to the organisation, its programme is Unallocated or has no lead, or the lead raised it or is its claimant. Advance payments have none.
- The lead needs no permission and acts only on their programme's pending requests. On a vendor payment the lead approves the request only; payments and the invoice are finance's.
- Finance may approve while the lead's step is outstanding, with a stored reason. Overriding a lead's rejection counts as outstanding, so it needs a reason too. Whoever approved as lead, or is the lead, can't approve as finance.
- Creator and claimant can't approve or pay their own request at any step; a payment they record on it waits for someone else. After approval they can't change their own claim's lines or an approved payment's amount (founder decision).
- The "One person handles finance" setting lifts both rules for finance: own requests, and approving as finance what they approved as lead. A lead still can't skip their own step.
- One optional step per request lives on the request itself, so there is no `approval_step` table.
- The lead's approval clears when anything they judged changes while pending (lines, Charged to, vendor or quotations, claimant, the event's programme) or on a reset to pending. Whenever a request comes to wait for a lead it didn't wait for before, that lead is notified again.
- Without `requests.view_all`, a user sees their own requests and those charged to a programme they lead (never Unallocated), directly or through its event, without a vendor payment's payments. Leads open only receipts and quotations, never payment proofs or payee bank and UPI details.
- Finance's queue leaves out what still waits for its lead.
- Notifications: see [reimbursements.md](reimbursements.md#notifications).

## Cost centres

A cost centre is where the work happens: "City" on volunteer screens, "Cost centre" on finance screens and in the CA workbook. Mumbai is inactive since that chapter closed.

- A request on an event takes the event's cost centre and stores none, as Programme follows Charged to; otherwise it stores its own. Every reader goes through `requestCostCentreId` (`packages/shared/src/cost-centre.ts`). Re-charging onto an event clears the request's own centre; moving off keeps the event's.
- A new pick must be an active centre, but keeping the current one is always allowed, so an old Mumbai record stays Mumbai.
- Inactive centres are hidden from pickers, filters and public surfaces; old records keep their label. The financial-year export's "City" header is a CSV contract.
- A centre's code never changes (the public feed uses it), and the last active one can't be deactivated.
- Every path that materialises an occurrence copies the series' centre; Kalakriti's linked technical event takes Bangalore's.

## Claim for others

See "Claim for others" in [reimbursements.md](reimbursements.md).

## Budgets

Finance → Budgets sets a year's budget for a programme, and optionally for a project under it, split by expense head, and shows it against the books (founder decisions).

- A head without a line has no budget, and ₹0 is a budget. A project with a budget can't change programme. A project's quoted budget (the amount quoted to a sponsor) plays no part here.
- Budgetable heads are those expense categories post to, plus `In-kind consumed` and `Gateway charges`, which post with a programme (founder decision). Spend on other expense heads (bank charges, depreciation) shows as unbudgeted. New budgets need an active programme other than Unallocated.
- Actual is the expense the books recognise by economic date, net of reversals, the same figures as Books → Income & expenditure. Actuals are never stored.
- Nothing is counted twice (`budgetYearView`, `packages/shared/src/budgets.ts`). A programme budget's actual is all its spend, projects included. A project budget's actual is nested under its programme and never added to the totals. Spend in a programme with no programme budget is Unbudgeted, so budgeted plus unbudgeted spend is the year's expenditure.
- Overspend shows in red only. Approvals, claims and vendor payments are never warned or blocked.

## Outcomes

Analytics → Outcomes derives impact from events already recorded; nothing is entered for it (founder decision). SQL in `packages/db/src/queries/outcomes.ts`, roll-up in `packages/shared/src/outcomes.ts`.

- **Events held**: sessions that have ended (or started, without an end time), not cancelled and not Kalakriti-managed. Kalakriti's linked event is a technical record whose people live in the Edition. Past sessions of a live series that nobody saved count too, with no recap and no attendance.
- **Children reached**: the sum of children attended over events with a completed social recap. These are child contacts, never unique children: a child at weekly classes counts each time.
- **Volunteer hours**: per event, members marked present times its duration. Attendance is counted per event before joining, so members never multiply children. Events without an end time add no hours.
- **Value of volunteer time**: hours times the hourly value finance sets. It is for reports only and is never posted to the books.
- **Coverage**: the page counts held events without a recap, attendance or end time, so a low figure is not read as low impact.

## Planned and deferred

Open: kept from the agreed design; none of this is built unless stated.

### In-kind

Built as consumed: income and an equal consumption, no movement, excluded from cash views. Holding in-kind gifts as assets waits for a fixed asset register. In-kind corpus gifts net to nothing in the Corpus Fund (CA to advise).

### Other deferred work

- Requests: a team lead moving an event between programmes until an expense links to it; frozen revisions and `supersedes_id`; actor columns `set null` instead of cascading with the login; a Zero sync allowlist (payee account numbers on advance payments still sync).
- Vendor invoices with GST components; TDS `withholding` and `tax_remittance`.
- Engagement reports, `issued_invoice` as an acknowledgement with no posting.
- Exports: donor statements.

### FCRA and FC-4

FCRA activation is its own gate before any foreign contribution; until then every import refuses non-INR money. It adds the FCRA registration scope, `org_account.fcra_role` routing, a foreign-source assessment on parties, original currency evidence, `contribution_ultimate_donor` for intermediaries, `ledger_entry.fcra_activity` and `fcra_expense_class` (nullable additions), a `fixed_asset` register and opening balances per FCRA account. FC-4 is a workbook built from these plus the CA-certified statements.

## Data protection and retention classes

Follows the trust's DPDP compliance guide, with DPDP obligations from about 12 May 2027.

- Encrypted and never synced: party ID numbers, party bank account numbers, receipt snapshot IDs, filing-row donor IDs, and payee account numbers and UPI IDs on saved accounts and requests ([reimbursements](reimbursements.md#storage-reveal-and-audit)). Planned: `org_account` bank details.
- Retention classes, held per record: financial evidence ten years from the end of the tax year; import payloads months (built: 30 days unimported, 180 days after a run); money-related audit rows ten years, others thirteen months. Only `import_row` carries the retention columns today.
- Expiry runs as a privileged process, never through product mutations, and preserves the append-only books.
- `collection_event` records the basis and notice per collection. Receipt processing (section 7(a)) and statutory disclosure (7(d)) don't authorise fundraising messages; that needs its own consent.
- An erasure request removes CRM data where permitted; evidence under statutory retention or legal hold stays under restricted access. Finance parties survive login deletion.

## Open items

- CA review of every founder decision, and sign-off of the cutover contracts in `finance-ledger-cutover.md`.
- Form 113 template and codes to verify against the portal before the first upload; whether CSR and partly refunded gifts are treated as built; whether the ₹2,000 cash limit carries over to the 2025 Act.
- GST is not needed unless the trust starts making taxable supplies.
