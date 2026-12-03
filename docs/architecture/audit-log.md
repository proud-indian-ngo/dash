# Audit ledger

An immutable record of who changed what: each authenticated, state-changing command writes one `audit_log` row. Start at `apps/web/src/lib/audit.ts`; coverage is enforced by `apps/web/src/lib/audit-entrypoint-coverage.test.ts`.

## What gets audited

- **Zero mutations:** every one, automatically, in the mutator's transaction.
- **Server functions and API routes:** every `POST` one must be listed in the coverage test as audited or exempt, or `bun run test:unit` fails. Audited ones call `runSessionAuditedAction` inside the export.
- **Sessionless actors:** DSC helper jobs and Aadhaar eSigns have no session, so they are audited with `runAuditedAction` in the name of the trustee or signer ([Aadhaar eSign](governance-resolutions.md#aadhaar-esign)). A DSC job's rows share its `jobId`, and a retry that takes over a lapsed lease may repeat a row.
- **Not audited:** reads, presigned-upload URLs, unauthenticated auth flows, signed webhooks, scheduled jobs, and the background effects a command triggers.
- **Audited even though they read:** anything that reveals sensitive data, such as encrypted identifiers, bank details, and finance exports and downloads.

## Row lifecycle

1. The runner inserts a `pending` row before the action runs. If that insert fails, the action does not run.
2. After the action, the row is finalised once as `success`, `denied` or `failure`. If finalising fails after a success, the caller gets `AuditFinalizationError` although the action completed.
3. A row recording how something already handed out ended, such as the audit pack's stream, is written final in one insert (`recordFinalAudit`).

A finalised row is never updated or deleted, with one exception: the nightly retention job removes actor and impersonator names from entries over 13 months old outside money and governance ([retention](auth.md#retention)). A new audited area that records money or governance goes in `RECORD_AUDIT_AREAS` (`@pi-dash/shared/retention`), matched on the action's first segment.

## Metadata

Allowed: stable action IDs, sanitised entity IDs (`sanitizeAuditTarget`), changed field names and bounded counts.

Forbidden: payloads and free text, secrets, contact details, file data, URLs and object keys, IP address and user agent, and error messages.

## Access

`audit_log.view` is enforced independently in the page's `beforeLoad` and in `/api/audit-log`. Kalakriti entries belong to an Edition, and reads apply its Edition and responsibility scopes.
