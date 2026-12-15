# Jobs (`packages/jobs`)

> **Load when**: pg-boss, `enqueue`, job handlers, schedules, retries, DLQ, `singletonKey`, `event_triggers`.
> **Related**: `notifications.md` (what `notify-*` and WhatsApp jobs deliver), `observability.md`, `data-layer.md`

pg-boss runs every asynchronous side effect. Start at `src/handlers/index.ts`, which registers each queue; `QUEUE_OVERRIDES` there gives each non-default option with its reason.

## Enqueueing

- Enqueue side effects with `enqueue()` from `@pi-dash/jobs/enqueue`. Never call notification, WhatsApp, Immich or R2 handlers directly from server functions, auth hooks or mutators. Account deletion is the one synchronous send ([notifications](notifications.md)).
- `@pi-dash/jobs/enqueue` is the lean entry, so mutators never pull in handler code. The `@pi-dash/jobs` barrel is server-only.
- Wrap side-effect enqueues in `withFireAndForgetLog()` so a pg-boss failure doesn't fail the main operation. Await `enqueue()` only when enqueueing is the operation.
- A job that must exist exactly when a write commits is sent in that transaction: `enqueue(name, data, { db: inTransaction(tx) })`.
- Never use `Date.now()` in idempotency or singleton keys. Pass the mutator's deterministic timestamp.
- CLI scripts enqueue through `startJobProducer()`, which starts no workers or schedules, and must stop it before exit.
- pg-boss cannot change an existing queue's policy, so handlers must stay safe against duplicates.

## Operations access

Retry and cancel take only the stored job ID and queue, so a request can't replace a payload. Unrestricted manual enqueue and raw payloads, output and error text are `super_admin` only; the `jobs.manage` API returns an explicit field allowlist, so a new operational field must be added to it.

The R2 deletion worker checks that `temporary-source` keys match this deployment's tmp layout before skipping reference checks, and durable deletion always rechecks references under the key lock.

## Adding a job

Add the payload type, queue name, worker registration and, if it recurs, a schedule. A schedule for a queue that was never created throws at startup and skips every schedule after it.

Workers that need web-only code (Razorpay import rules, the Leegality and signing clients) are registered by the web server in `apps/web/server/plugins/jobs.ts`. `razorpay-sync-payment` rethrows errors with name and Postgres code only, so pg-boss never stores donor details ([finance-income.md](finance-income.md)).

## Schedules

`src/schedules.ts` holds every cron, in IST, and which ones are gated on env vars.

- Maintenance that acts on current state uses `missed: "once"`, so an occurrence that came due while the app was down runs on the next pass. Reminders and digests keep the default `skip`, because a send hours late is worse than none.
- `razorpay-reconcile` never runs with a test key in production.
- `gift-a-smile-expire-holds` runs every minute and its workers live in the web app, beside the Razorpay client ([checkout](gift-a-smile.md#checkout)). The delivery note, the refund note, the organiser emails and the daily `gift-a-smile-reconcile` comparison live there too.
- `expire-event-interests` sets `reviewed_at` with a null `reviewed_by`, notifies no one and writes no audit entry. Approve, reject and cancel all require `pending`, so expiry is final.
- `sync-public-events-deploy` and `sync-gift-a-smile-deploy` keep their feed fingerprints in memory, so the first run after a restart always dispatches to the website.
- `collect-esign-signatures` takes over deciding resolutions past their date while Leegality is configured ([Aadhaar eSign](governance-resolutions.md#aadhaar-esign)). R2 backups are in [backups.md](../backups.md#files-in-r2).

## Kalakriti jobs

Lifecycle and schedule commands enqueue after commit, with singleton keys from the Edition and the transition or schedule revision. The planned-close reminder never closes registration itself. Transport-change notices reload the assignment before sending.

## Database connection and Zero event triggers

Worker and CLI producer connections append `-c event_triggers=off` (`src/database-url.ts`). Drizzle and Zero keep the original URL with triggers on.

Why: Zero's DDL-start trigger emits a transactional logical message before a standalone `DROP INDEX CONCURRENTLY`, which PostgreSQL then rejects (`0A000`, "must be first action in transaction"). pg-boss issues such drops during index maintenance, which caused repeated `jobs/error` logs.

- pg-boss owns only the unsynced `pgboss` schema. Never run application migrations over these connections or publish `pgboss` through Zero.
- Keep the setting session-scoped, not in the shared URL, on the role or global.
- It needs PostgreSQL 17+ and superuser or SET privilege.
