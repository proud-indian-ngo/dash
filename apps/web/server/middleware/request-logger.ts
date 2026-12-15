import {
  formatTraceparent,
  generateSpanId,
  generateTraceId,
  parseTraceparent,
} from "@pi-dash/observability/trace-context";
import { runWithTraceId } from "@pi-dash/observability/trace-store";
import { createRequestLogger } from "evlog";
import { defineMiddleware } from "nitro/h3";

const SKIP_PREFIXES = ["/_build/", "/assets/", "/_server/"];
const SKIP_EXACT = new Set(["/api/log/ingest", "/api/health", "/api/version"]);

/**
 * Path parts that are credentials and so never logged. A Basket's id is the
 * donor's only key to confirm, release and read it.
 */
const SECRET_PARTS: [RegExp, string][] = [
  [/^(\/api\/gift-a-smile\/baskets\/)[^/]+/, "$1:id"],
  // An organiser's management token is their only key to a Fundraiser.
  [/^(\/api\/gift-a-smile\/fundraisers\/manage\/)[^/]+/, "$1:token"],
];

function loggedPath(path: string): string {
  let logged = path;
  for (const [pattern, replacement] of SECRET_PARTS) {
    logged = logged.replace(pattern, replacement);
  }
  return logged;
}

function shouldSkip(path: string): boolean {
  return SKIP_EXACT.has(path) || SKIP_PREFIXES.some((p) => path.startsWith(p));
}

export default defineMiddleware(async (event, next) => {
  const path = event.url.pathname;
  if (shouldSkip(path)) {
    return next();
  }

  const incoming = parseTraceparent(event.req.headers.get("traceparent"));
  const traceId = incoming === null ? generateTraceId() : incoming.traceId;
  const spanId = generateSpanId();

  event.context.traceId = traceId;
  event.context.spanId = spanId;

  const log = createRequestLogger({
    method: event.req.method,
    path: loggedPath(path),
    requestId: traceId,
  });
  event.res.headers.set("X-Request-Id", traceId);
  event.res.headers.set("traceparent", formatTraceparent(traceId, spanId));

  const result = await runWithTraceId(traceId, () => next());

  const { status } = event.res;
  log.set({
    spanId,
    traceId,
    ...(status === undefined ? {} : { status }),
  });
  log.emit();

  return result;
});
