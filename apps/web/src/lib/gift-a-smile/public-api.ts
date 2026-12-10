import {
  getPublicGiftSource,
  type PublicGiftSource,
} from "@pi-dash/db/queries/public-gift-a-smile";
import { env } from "@pi-dash/env/server";
import {
  buildGiftFeed,
  buildGiftStatus,
  giftCorsOrigin,
} from "@pi-dash/shared/gift-a-smile";
import { createRequestLogger } from "evlog";

import { trustedClientIp } from "@/lib/client-ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { readRequestBody } from "@/lib/read-request-body";
import { createTtlCache, type TtlCache } from "@/lib/ttl-cache";

/**
 * The read side of the public Gift a Smile API, called by proudindian.ngo
 * from the visitor's browser and from its build. No cookies are read or set.
 */

// One visitor's page polls the status every ten seconds; an office or a
// college shares one address.
const RATE_LIMIT_PER_MINUTE = 120;
// Both reads share one copy of the Wishes for this long, so a busy evening
// costs the database one query every ten seconds.
const SOURCE_TTL_MS = 10_000;
const CACHE_CONTROL = "public, max-age=10";

const DEFAULT_WEBSITE_ORIGIN = "https://proudindian.ngo";

/** CORS headers for one request: the website's origin, or none at all. */
export function giftCorsHeaders(request: Request): Record<string, string> {
  const origin = giftCorsOrigin(
    request.headers.get("origin"),
    new URL(env.WEBSITE_ORIGIN ?? DEFAULT_WEBSITE_ORIGIN).origin,
    env.NODE_ENV !== "production"
  );
  // A shared cache must not hand one origin's answer to another.
  return origin
    ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
    : { Vary: "Origin" };
}

export function giftPreflight(request: Request, methods: string): Response {
  return new Response(null, {
    headers: {
      ...giftCorsHeaders(request),
      "Access-Control-Allow-Headers": "Accept, Content-Type",
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Max-Age": "86400",
    },
    status: 204,
  });
}

export function giftMethodNotAllowed(
  request: Request,
  allow: string
): Response {
  return Response.json(
    { error: "Method not allowed" },
    { headers: { ...giftCorsHeaders(request), Allow: allow }, status: 405 }
  );
}

export interface GiftReadDeps {
  cache: TtlCache<PublicGiftSource>;
  checkRateLimit: typeof checkRateLimit;
  getSource: () => Promise<PublicGiftSource>;
  now: () => number;
}

const defaultDeps: GiftReadDeps = {
  cache: createTtlCache<PublicGiftSource>({
    maxEntries: 1,
    ttlMs: SOURCE_TTL_MS,
  }),
  checkRateLimit,
  getSource: () => getPublicGiftSource(env.BETTER_AUTH_URL),
  now: Date.now,
};

export async function handleGiftRead(
  request: Request,
  kind: "feed" | "status",
  deps = defaultDeps
): Promise<Response> {
  const cors = giftCorsHeaders(request);
  const noStore = { ...cors, "Cache-Control": "no-store" };
  const rateLimit = deps.checkRateLimit(
    `gift-a-smile:${kind}:${trustedClientIp(request) ?? "unknown"}`,
    RATE_LIMIT_PER_MINUTE
  );
  if (!rateLimit.allowed) {
    const limited = rateLimitResponse(rateLimit);
    for (const [key, value] of Object.entries(noStore)) {
      limited.headers.set(key, value);
    }
    return limited;
  }
  const now = deps.now();
  try {
    let source = deps.cache.get("source", now);
    if (!source) {
      source = await deps.getSource();
      deps.cache.set("source", source, now);
    }
    const body =
      kind === "feed"
        ? buildGiftFeed(source.campaign, source.wishes, now)
        : buildGiftStatus(source.campaign, source.wishes, now);
    return Response.json(body, {
      headers: { ...cors, "Cache-Control": CACHE_CONTROL },
    });
  } catch (error) {
    const log = createRequestLogger({
      method: "GET",
      path: `/api/gift-a-smile/${kind}`,
    });
    log.error(error instanceof Error ? error : String(error));
    log.emit();
    return Response.json(
      { error: "The wishlist is unavailable right now" },
      { headers: noStore, status: 500 }
    );
  }
}

/** A JSON answer for the write side: never cached, CORS for the website only. */
export function giftJson(
  request: Request,
  body: unknown,
  status = 200
): Response {
  return Response.json(body, {
    headers: { ...giftCorsHeaders(request), "Cache-Control": "no-store" },
    status,
  });
}

const MAX_WRITE_BODY_BYTES = 32 * 1024;

/** The rate limit of the Basket routes; a refusal, or null to go on. */
export function giftRateLimited(
  request: Request,
  bucket: string,
  perMinute: number
): Response | null {
  const rateLimit = checkRateLimit(
    `gift-a-smile:${bucket}:${trustedClientIp(request) ?? "unknown"}`,
    perMinute
  );
  if (rateLimit.allowed) {
    return null;
  }
  const limited = rateLimitResponse(rateLimit);
  for (const [key, value] of Object.entries(giftCorsHeaders(request))) {
    limited.headers.set(key, value);
  }
  return limited;
}

/**
 * The gate every public write passes: the rate limit, then a small JSON
 * body. Answers with the refusal, or the parsed body.
 */
export async function giftWriteBody(
  request: Request,
  bucket: string,
  perMinute: number
): Promise<{ body: unknown } | { response: Response }> {
  const limited = giftRateLimited(request, bucket, perMinute);
  if (limited) {
    return { response: limited };
  }
  const read = await readRequestBody(request, {
    maxBytes: MAX_WRITE_BODY_BYTES,
    timeoutMs: 3000,
  });
  if (!read.ok) {
    return {
      response: giftJson(request, { error: "unreadable_body" }, 400),
    };
  }
  if (read.text.trim() === "") {
    return { body: null };
  }
  try {
    return { body: JSON.parse(read.text) as unknown };
  } catch {
    return { response: giftJson(request, { error: "invalid_json" }, 400) };
  }
}
