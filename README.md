# Proud Indian Dashboard

The dashboard Proud Indian's volunteers, team leads and admins use to run the organisation. Data syncs in real time through Rocicorp Zero. External services are Resend, the WhatsApp Cloud API and GoWA gateway, Cloudflare R2 and Immich ([DEPLOYMENT.md](DEPLOYMENT.md)).

Volunteers aged 18 or over register at `/register`; admins can also create accounts directly.

## What it does

- People and access: users, roles and permissions, bans, orientation tracking. See [auth](docs/architecture/auth.md) and [authorization](docs/architecture/authorization.md).
- Requests and expenses: reimbursements and advance payments, approved by the programme lead then finance, with cash vouchers, payee signatures and payment proof. See [reimbursements](docs/architecture/reimbursements.md), [cash vouchers](docs/architecture/cash-vouchers.md) and [finance overview](docs/architecture/finance-and-programmes.md).
- Vendors: supplier profiles, vendor payments and invoice approval. See [vendor payments](docs/architecture/vendor-payments.md).
- Events and teams: teams, one-time and recurring events, attendance, interest, updates, photos in Immich and anonymous feedback. See [teams and events](docs/architecture/teams-and-events.md) and [recurring events](docs/architecture/recurring-events.md).
- Analytics: spending over time, and outcomes (children reached, volunteer hours) derived from recorded events. See [outcomes](docs/architecture/finance-and-programmes.md#outcomes).
- Kalakriti: each yearly Edition, from Center registration to results, awards and ID cards. See [Kalakriti registration](docs/architecture/kalakriti-registration.md) and the [glossary](CONTEXT.md).
- Gift a Smile: the yearly wishlist of children's gifts that donors pay for on proudindian.ngo. See [Gift a Smile](docs/architecture/gift-a-smile.md).
- Income and books: donors, contributions (manual, CSV, give.do and Razorpay), bank statements, donation receipts, the donations return, the ledger and the CA's audit pack. See [finance overview](docs/architecture/finance-and-programmes.md), which links the rest.
- Budgets: a year's budget per programme and project by expense head, against actual spending. See [finance overview](docs/architecture/finance-and-programmes.md#budgets).
- Grants: CSR and specific-grant agreements with tranches, budgets, utilisation and signed utilisation certificates. See [grants](docs/architecture/finance-grants.md).
- Notifications: in-app, email and WhatsApp, with per-topic preferences and digests. See [notifications](docs/architecture/notifications.md) and [jobs](docs/architecture/jobs.md).
- Social and public APIs: the Social API and page, and the public events feed for proudindian.ngo. See [social API](docs/architecture/social-api.md).
- Assistants: an MCP server at `/api/mcp` for ChatGPT, Claude and other assistants to answer questions, list sessions and sign volunteers up. See [assistants](docs/architecture/assistants.md).
- Governance: the trustee register, deed versions, a document vault, circular resolutions and board meetings with signed records, a compliance calendar, declarations of interests, and policies everyone accepts. See [governance](docs/architecture/governance.md), which links the rest.
- Audit log: an immutable history of user actions. See [audit log](docs/architecture/audit-log.md).
- Privacy: notice and consent at sign-up, per-purpose consent, and data requests. See [auth](docs/architecture/auth.md#data-rights).
- Settings: personal settings for everyone, and organisation settings, roles, integrations and API tokens by permission.

## Getting started

Requires Bun and Docker.

1. `bun install`
2. `cp .env.sample .env` and fill in the values ([variables](DEPLOYMENT.md#environment-variables)).
3. `bun run db:start`, then `bun run db:migrate` and `bun run zero:generate`.
4. Optional: `bun run seed` for sample data, or `bun run auth:seed-admin` with `ADMIN_EMAIL` and `ADMIN_PASSWORD` set for a first admin.
5. `bun run dev`

| Service | URL |
|---|---|
| Web app | http://localhost:3001 |
| Zero cache | http://localhost:4848 |
| Drizzle Studio (`bun run db:studio`) | http://localhost:5555 |

E2E tests run against their own database and stack ([E2E testing](docs/architecture/e2e-testing.md)).

## Handing an issue to an agent

- Label an open issue `agent` (Claude) or `agent:codex` (Codex). The labels also work in Linear (team PRO), which syncs with GitHub.
- The agent swaps the label for `agent:working`, then `agent:pr` once it links a pull request, or `agent:blocked` after asking a question on the issue.
- To retry a blocked issue, remove `agent:blocked` and add `agent` again.
- Closing an agent's pull request without merging drops the work; the controller's nightly cleanup then removes its worktree and branches.

## Documentation

- [Architecture chapters](docs/architecture/index.md)
- [DEPLOYMENT.md](DEPLOYMENT.md): hosting, environment variables and build steps
- [CONTEXT.md](CONTEXT.md): Kalakriti, Finance and Gift a Smile glossary
- [project-structure.md](project-structure.md): repository map
- [REVIEW_GUIDELINES.md](REVIEW_GUIDELINES.md): code review guidelines
