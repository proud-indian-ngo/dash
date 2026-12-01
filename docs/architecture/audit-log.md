# Audit ledger

An immutable record of who changed what. Each authenticated, state-changing command writes one `audit_log` row. Start at `apps/web/src/lib/audit.ts` (runner and sanitising); the coverage test is `apps/web/src/lib/audit-entrypoint-coverage.test.ts`.

## What gets audited

- **Zero mutations:** every one, automatically. `apps/web/src/routes/api/zero/mutate.ts` wraps each mutator and inserts the row in the same transaction.
- **Server functions:** wrap the body in `runSessionAuditedAction`.
  - Every `POST` server function must be listed in the coverage test, as audited or exempt. An unlisted one fails `bun run test:unit`.
  - Audited ones must call `runSessionAuditedAction` inside the export.
- **API routes:** every `POST` route is classified in the same test. Authenticated ones use `runSessionAuditedAction`. The Social API's `posted` uses `runAuditedAction`.
- **DSC helper jobs:** the helper has no session, so `apps/web/src/lib/governance/signing-jobs.ts` audits each job's completion and failure with `runAuditedAction` in the name of the trustee who started it. A refused job writes two rows, the completion attempt and the failure; a retry that takes over a lapsed settle lease may repeat a row. `jobId` in the metadata ties a job's rows together; the failure message stays on the job.
- **Aadhaar eSign:** each eSign taken from Leegality is audited with its document's sign action (`circular.sign`, `meeting.sign_minutes`, `governance.sign_declaration`, `utilisation_certificate.sign`; method `esign`) in the signer's name, by the check or the scheduled job; pressing a check is its own `*.esign.collect` action in the presser's name. See [Aadhaar eSign](governance-resolutions.md#aadhaar-esign).
- **Not audited:** reads, navigation, presigned-upload URLs, unauthenticated auth flows, signed webhooks, scheduled jobs, and the background effects a command triggers.
- **Audited even though they read:** revealing an encrypted identifier, a vendor's bank account or a payee's account number and UPI ID, the CA workbook, audit pack and donations return exports, and filing and certificate downloads, because they carry sensitive data.

## Row lifecycle

1. The runner inserts a `pending` row before the action runs. If that insert fails, the action does not run.
2. After the action, the row is finalised once, as `success`, `denied` or `failure`, with retries.
3. If finalising fails after a success, the caller gets `AuditFinalizationError`; the action itself has completed.
4. A row recording how something already handed out ended, such as the audit pack's stream, is written final in one insert (`recordFinalAudit`), with no pending step.

A finalised row has no update or delete path, with one exception: the nightly retention job replaces the actor's and impersonator's names with "Name removed" on entries over 13 months old, except those on money and governance (`RECORD_AUDIT_AREAS` in `@pi-dash/shared/retention`, matched on the action's first segment). A new audited area that records money or governance goes in that list. See [retention](auth.md#retention).

## Metadata

Allowed:
- stable action IDs
- sanitised entity IDs (`sanitizeAuditTarget`)
- changed field names
- bounded counts

Forbidden:
- payloads and free text
- secrets
- contact details
- file data, URLs and object keys
- IP address and user-agent
- error messages

## Access

`audit_log.view` is enforced twice, independently: in the page's `beforeLoad` and in `/api/audit-log`. Kalakriti audit entries belong to an Edition, and reads apply its Edition and responsibility scopes.
