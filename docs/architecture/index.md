# Architecture chapters

One chapter per subsystem. Agents route through `.ruler/agent-guide.md`; this list is for people.

| Chapter | Covers |
|---|---|
| [assistants](assistants.md) | The MCP server for ChatGPT, Claude and other assistants |
| [audit-log](audit-log.md) | The audit ledger and allowed metadata |
| [auth](auth.md) | Better Auth, sessions and sign-in |
| [authorization](authorization.md) | Permissions, roles and checks on server and client |
| [caching](caching.md) | Auth and permission caches, rate limiting |
| [cash-vouchers](cash-vouchers.md) | Cash vouchers and the voucher limit |
| [data-layer](data-layer.md) | Zero, Drizzle, sync, queries, mutators and SSR loaders |
| [design-language](design-language.md) | Visual design: tokens, fonts, pages, sheets and menus |
| [e2e-testing](e2e-testing.md) | Playwright setup, seeds and auth state |
| [editor](editor.md) | The Plate rich-text editor |
| [env-and-secrets](env-and-secrets.md) | Environment contracts, secrets and worktree ports |
| [file-uploads](file-uploads.md) | R2 uploads, attachments, media reads and Immich |
| [finance-and-programmes](finance-and-programmes.md) | Finance overview: programmes, projects, funds, Charged to |
| [finance-income](finance-income.md) | Donors, contributions, imports, Razorpay, give.do |
| [finance-grants](finance-grants.md) | Grant agreements, tranches, budgets and utilisation |
| [finance-bank-statements](finance-bank-statements.md) | Bank statement lines and matching |
| [finance-books](finance-books.md) | Ledger, posting rules, opening balances, year close |
| [finance-receipts-and-returns](finance-receipts-and-returns.md) | Donation receipts and the donations return (Form 113/114) |
| [finance-ledger-cutover](finance-ledger-cutover.md) | Ledger cutover and CA handoff |
| [gift-a-smile](gift-a-smile.md) | The Gift a Smile wishlist: Campaign, Wishes and import |
| [governance](governance.md) | Trustee register, deed versions, vault and the signing service |
| [governance-compliance](governance-compliance.md) | Compliance calendar, declarations of interests, policies, child-safeguarding gate |
| [governance-meetings](governance-meetings.md) | Board meetings and minutes |
| [governance-resolutions](governance-resolutions.md) | Circular resolutions and DSC signing |
| [jobs](jobs.md) | pg-boss handlers, schedules and retries |
| [kalakriti-registration](kalakriti-registration.md) | Kalakriti Editions, registration, event day, results and awards |
| [monorepo](monorepo.md) | Workspaces, Turborepo and Docker |
| [notifications](notifications.md) | Inbox, email and WhatsApp delivery |
| [observability](observability.md) | Structured logging with evlog |
| [pdf](pdf.md) | Vouchers, receipts and ID cards as PDFs |
| [recurring-events](recurring-events.md) | Recurring events and the public events feed |
| [reimbursements](reimbursements.md) | Reimbursements, payouts, claim for others, year export |
| [shared](shared.md) | Client-safe constants in `@pi-dash/shared` |
| [social-api](social-api.md) | Social API and the Social page |
| [teams-and-events](teams-and-events.md) | Teams, events, attendance, interest, orientation and smaller pages |
| [vendor-payments](vendor-payments.md) | Vendors, vendor payments and invoice approval |

Also see the [query performance audit](../query-performance-audit.md), the [repository map](../../project-structure.md) and [DEPLOYMENT.md](../../DEPLOYMENT.md).
