# Observability

> **Load when**: evlog, `createRequestLogger`, `withTaskLog`, `withFireAndForgetLog`, `/api/log/ingest`, request or error logging, PostHog, source maps.
> **Related**: `jobs.md`, `notifications.md`

All logging uses evlog wide events. Never use `console.error`, on the server or the client.

## Server logging

| Helper | From | Use |
|---|---|---|
| `createRequestLogger()` | `evlog` | One wide event: `log.set()` for context, `log.error()` for errors, `log.emit()` to flush |
| `withTaskLog()` | `@pi-dash/observability` | In-process retry with logging. Not for enqueueing; pg-boss has its own retry |
| `withFireAndForgetLog()` | `@pi-dash/observability` | Fire-and-forget with logging; no retry, no rethrow |

## Request events

`apps/web/server/middleware/request-logger.ts` creates the logger before awaiting the handler, because evlog computes `durationMs` from logger creation at emit time and overwrites any manual value. The duration covers handler execution only.

Job handlers log through `createNotifyHandler()`.

## Client logging

Client catch blocks use `log.error()` from `evlog`; errors ship to `/api/log/ingest`.
The anonymous ingest endpoint accepts the client's 25-event batch, limits each
body to 256 KiB, and rate limits each trusted client IP. Ingested events stay
logs, marked `source: "client"`; they never reach Error Tracking.

## PostHog

Every server event and PostHog event carries `APP_ENV` and the release, the commit SHA the Docker build reads from `.git` (see `DEPLOYMENT.md`). Local builds have no release.

**Server errors.** Two paths send server errors to Error Tracking through one `posthog-node` client (`apps/web/src/lib/server/error-tracking.ts`):

- The evlog drain in `server/plugins/logger.ts` exports logs over OTLP and sends each server event at `error` level with an `error` field, rebuilt from the stack evlog keeps in production.
- Middleware in `apps/web/src/start.ts` captures what API routes and server functions throw, with the route or function name and trace ID, then rethrows, so responses are unchanged. A server-function throw still answers 200 with the serialized error; a refusal answers with its status. Server errors are personless: they are sent whatever the person's analytics consent, so they carry no user ID, and the trace ID links each one to the request's own logs.

Both skip refusals and abort errors. A refusal is a 4xx `status` or `statusCode` on an error, or its cause, whose class is one of ours or better-auth's `APIError` (`refusalStatus` in `@pi-dash/observability`, matched by name since the drain sees only the serialized error). Any status is not enough: clients that copy an upstream API's status (`CloudApiError`, `RazorpayApiError`, `EmailSendError`) carry Meta's or Razorpay's 401 when a token expires, which is our fault and is reported. A class missing from the list is reported, the safe side. Expected refusals therefore carry a status on a listed class:

- `HttpError` takes 400 for input the server refuses, 409 for a request the records' current state refuses, 429, and 401, 403 and 404 ([authorization](authorization.md#enforcement)).
- The function middleware answers Start's input-validator failure, a plain `Error` whose message is the schema's issues as JSON, as a 400. A quiet 400 would also hide client and server schemas drifting apart, such as a stale bundle after a deploy, so each one logs a warning (`inputValidationRefused`) with the function name and each issue's path and code, never the values, for counting.
- `withSafeErrors` and the governance functions' `userFacing` turn domain errors written for the user into 409s with only their message (`userFacingError`). A package error that is always a refusal sets `status` itself and joins the list, as `PartyConflictError` does.
- A domain error written for the user can still be a fault: missing configuration or reference data, or the signing service unreachable, answering 5xx or rejecting its token. It is thrown with `fault: true`, passes through with its message and stays reported; `withSafeErrors` also logs it.
- `logErrorAndRethrow` logs refusals as warnings with their name and status.

Zero mutator refusals never reach Error Tracking: the push handler returns them as results, and Zero logs them to the console. Each error is captured once per request, matched by object or by name and message: a handler that passes an error to `log.error()` and rethrows it is reported by the drain only, and a different error thrown later in the same request is still reported. Messages, stacks and causes are scrubbed first: a Drizzle query error's `params:` values are dropped, and emails, card numbers, JWTs, bearer tokens, IBANs, phone numbers with a country code, and Indian mobile numbers without one (10 digits starting with 6 to 9, whole or grouped 5-5, 4-3-3 or 3-3-4, optionally after 0 or 91) are masked. Longer digit runs, IDs joined by `_`, decimals and dates stay. Routes are path templates, with UUID, long hex and numeric segments as `:id`. Loader and `beforeLoad` errors during SSR are not captured on the server unless they come from a server function: the router renders them into the error boundary, so the request middleware never sees a throw, and Start has no router-wide hook. The router dehydrates the error, so the browser's boundary captures it after hydration, without the server stack.

**Browser.** posthog-js runs only for a signed-in person who has given analytics consent (see [notice and consent](auth.md#age-notice-and-consent)): `setAnalyticsConsent` in `apps/web/src/lib/posthog.ts` gates initialization and every capture, and withdrawing in Settings opts out at once. Consent covers the signed-in dashboard only: leaving `_app` without a reload (an expired session, the consent page) turns analytics off and drops the identity until the next sign-in. Consent changes and captures all go through `loadPostHogAfterLoad`'s one shared promise, so they apply in the order made; separate dynamic imports settle in any order, and an "off" landing last once left analytics silently stopped. Until someone answers, a strip on every dashboard page asks once (`ConsentQuestion`); there is no question at sign-up. Without consent nothing reaches PostHog, browser errors included: what the error boundaries catch still reaches the evlog client logs, but window errors and unhandled rejections go unreported. Routine initialization waits for the page load event so its SDK download does not compete with initial assets; error boundaries can load it immediately. For consenting people, posthog-js owns browser errors: it captures window errors and unhandled rejections, and the two error boundaries capture what they catch, once per error. Console errors are not captured, since React logs every caught error there. Pageviews are route templates (`/teams/$id`), one per pathname. Heatmaps are on, since the analytics consent names clicks and scrolling; posthog-js keys their points by raw URL, so `before_send` re-keys them by the template recorded for each pathname and drops points it can't place. Dead clicks and session replay stay off in code, because a recording shows other people's details; the project settings also keep replay and dead clicks off. The project's **Enable heatmaps for web** must stay on: with it off, PostHog drops heatmap data at ingestion even though the code turns heatmaps on. `before_send` drops IPs, raw URLs, referrers and query strings in stack frames, and disables GeoIP; the PostHog project must also have **Discard client IP data** on. Identity is the opaque user ID and role, reset on logout. A switch to another account resets it only within one page load, since the identified ID is module state.

**Erasure.** Erasing an account ([data rights](auth.md#data-rights)) or an admin deleting one enqueues `posthog-delete-person`, which calls the private API's `persons/bulk_delete` on the app host (not the ingestion host) with the user ID as distinct ID and `delete_events`. That covers browser events, and any older server exceptions that still carry the ID. PostHog answers 202 with no person found for someone it never saw, which counts as done; any other failure throws, and the job retries for about three hours before the dead-letter queue. PostHog removes the person shortly after and the events in its weekly deletion batch. Without `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID` the job logs `posthog_deletion_not_configured` and skips.

**Source maps.** The client build emits hidden source maps, so browsers never fetch them; the Docker build uploads them to PostHog and deletes the maps and their compressed variants, so they never ship, and `/assets/*.map` answers 404. The upload is best effort: a skipped or failed upload leaves that release unsymbolicated, and the build still succeeds. After either outcome, the build recreates Nitro's existing compressed JavaScript from the final chunks because the CLI can rewrite them. Redeploying a commit does not retry an upload ([DEPLOYMENT.md](../../DEPLOYMENT.md#observability)). Server code has no maps: Nitro's output is unminified enough to read.

**Zero.** zero-cache exports logs only when `ZERO_OTEL_LOGS_EXPORTER` is set.

Zero mutation results go through `handleMutationResult()` (`apps/web/src/lib/mutation-result.ts`), which logs and shows an error toast. Do not inline `if (res.type === "error") toast.error(...)`.
