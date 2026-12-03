# Observability

> **Load when**: evlog, `createRequestLogger`, `withTaskLog`, `withFireAndForgetLog`, `/api/log/ingest`, request or error logging, PostHog, source maps.
> **Related**: `jobs.md`, `notifications.md`

All logging uses evlog wide events. Never use `console.error`, on the server or the client.

## Server logging

Use `createRequestLogger()` for one wide event per unit of work, `withTaskLog()` for in-process retry (not for enqueueing; pg-boss has its own retry) and `withFireAndForgetLog()` for work that must not fail the caller. The last two are in `@pi-dash/observability`.

The request middleware creates its logger before awaiting the handler, because evlog computes `durationMs` from logger creation and overwrites any manual value.

## Client logging

Client catch blocks use `log.error()` from `evlog`; events ship to the anonymous, rate-limited `/api/log/ingest`. Ingested events stay logs marked `source: "client"` and never reach Error Tracking.

Zero mutation results go through `handleMutationResult()` (`apps/web/src/lib/mutation-result.ts`), which logs and toasts. Don't inline `if (res.type === "error") toast.error(...)`.

## PostHog

Every server and PostHog event carries `APP_ENV` and the release, the commit SHA ([DEPLOYMENT.md](../../DEPLOYMENT.md)).

**Server errors.** Two paths feed Error Tracking through one `posthog-node` client: the evlog drain (`server/plugins/logger.ts`) sends `error`-level events, and middleware in `apps/web/src/start.ts` captures what API routes and server functions throw, then rethrows. Server errors are sent regardless of the person's analytics consent, so they carry no user ID; the trace ID links each to its request's logs.

Both skip refusals. A refusal is a 4xx status on an error, or its cause, whose class is on our list (`refusalStatus` in `@pi-dash/observability`, matched by name because the drain sees only the serialized error). A status alone is not enough: clients that copy an upstream status (`CloudApiError`, `RazorpayApiError`, `EmailSendError`) carry Meta's or Razorpay's 401 when our token expires, which is our fault and must be reported. An unlisted class is reported, the safe side. So:

- Throw expected refusals as `HttpError` ([authorization](authorization.md#enforcement)), or set `status` on a package error that is always a refusal and add it to the list.
- Start's input-validator failure is answered as a 400, but a quiet 400 would hide client and server schemas drifting apart (a stale bundle after a deploy), so each logs an `inputValidationRefused` warning with issue paths and codes, never values.
- A domain error written for the user can still be a fault (missing configuration, the signing service down). Throw it with `fault: true` so it passes its message through and stays reported.

Each error is captured once per request, matched by object or by name and message, so a handler that logs and rethrows is reported once. Messages, stacks and causes are scrubbed of Drizzle query `params`, emails, card numbers, tokens, IBANs and phone numbers before sending; routes are reported as path templates. Zero mutator refusals never reach Error Tracking: they return as results.

Gotcha: loader and `beforeLoad` errors during SSR are not captured on the server unless they come from a server function. The router renders them into the error boundary, so the request middleware never sees a throw, and Start has no router-wide hook. The browser's boundary captures the dehydrated error after hydration, without the server stack.

**Browser.** posthog-js runs only for a signed-in person who has given analytics consent ([notice and consent](auth.md#age-notice-and-consent)); `setAnalyticsConsent` in `apps/web/src/lib/posthog.ts` gates initialization and every capture. Leaving `_app` without a reload turns it off and drops the identity. Consent changes and captures share one promise so they apply in order; separate dynamic imports once let a late "off" leave analytics silently stopped. Without consent nothing reaches PostHog, browser errors included.

Privacy rules, split between code and the PostHog project settings:

- Session replay and dead clicks stay off in code and in the project, because a recording shows other people's details.
- Heatmaps are on, since the consent names clicks and scrolling. The project's **Enable heatmaps for web** must stay on, or PostHog drops the data at ingestion. `before_send` re-keys points by route template, because posthog-js keys them by raw URL.
- `before_send` drops IPs, raw URLs, referrers and stack-frame query strings, and disables GeoIP. The project must also have **Discard client IP data** on.
- Identity is the opaque user ID and role. A switch to another account resets it only within one page load.

Console errors aren't captured, since React logs every caught error there.

**Erasure.** Erasing or deleting an account ([data rights](auth.md#data-rights)) enqueues `posthog-delete-person`, which calls `persons/bulk_delete` on the app host, not the ingestion host, with the user ID and `delete_events`. PostHog answers 202 even for a person it never saw, which counts as done; other failures retry for about three hours. Events go in PostHog's weekly deletion batch.

**Source maps.** The client build emits hidden source maps; the Docker build uploads them to PostHog and deletes them, compressed variants included, so they never ship. The upload is best effort and a redeploy of the same commit doesn't retry it ([DEPLOYMENT.md](../../DEPLOYMENT.md#observability)). The build then recreates Nitro's compressed JavaScript, because the upload CLI can rewrite chunks. Server code has no maps; Nitro's output is readable unminified.
