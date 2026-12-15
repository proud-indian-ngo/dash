# Caching and Rate Limiting

> **Load when**: auth or permission cache, `getCachedAuth`, `invalidateAuthCache`, `invalidatePermissionCache`, rate limiting, `checkRateLimit`, 429, cache TTLs.
> **Related**: `auth.md`, `authorization.md`, `data-layer.md`

Every cache and limiter is in memory in one process, with no Redis or shared layer, by design for the single-process deployment. Running several instances would need shared invalidation and counters: `invalidatePermissionCache(roleId)` clears only the local process, and rate-limit counters are lost on restart.

## Auth cache

`apps/web/src/lib/auth-cache.ts` wraps `getAuth()` on the client and shares one in-flight request, which stops fan-out from viewport preloading. Call `invalidateAuthCache()` after sign-in, sign-out or a role change.

## User admin cache

The Users page keeps its last private list and role options in browser memory for the current session and refreshes them in the background. Auth invalidation clears both and invalidates pending reads, so an older response cannot restore private data after sign-out.

## Rate limiter

`apps/web/src/lib/rate-limit.ts`. Each caller sets its own key and limit.

Anonymous endpoints key on the visitor from `trustedClientIp()` (`apps/web/src/lib/client-ip.ts`). Production traffic arrives through Cloudflare, then Dokploy's Traefik, which trusts Cloudflare's ranges, keeps the `x-forwarded-for` Cloudflare built and appends its peer. When the right-most hop is a Cloudflare edge the visitor is the hop before it; otherwise the visitor is the right-most hop. Earlier entries and `cf-connecting-ip` are untrusted, and a missing or malformed hop falls into one shared bucket. IPv6 visitors are keyed on their /64, as Better Auth does, so rotating addresses inside one prefix doesn't buy fresh buckets. The Cloudflare ranges in that file must match Traefik's `trustedIPs` ([deployment checklist](../../DEPLOYMENT.md#production-checklist)).

Better Auth has its own limits, separate from this limiter. Its route hands it the same visitor as a single-value `x-forwarded-for`, which keys those limits and becomes the session IP. Better Auth's `trustedProxies` option is not used: it skips every Cloudflare hop, so a client calling from inside Cloudflare could put a forged entry in charge.

## Public events feed

`/api/public/events` is cached in the server and for longer in browsers, so a centre deactivated in Settings can linger after it leaves the server's cache. If the database can't be read, the last active cost centre codes keep serving for up to a day.

## Gift a Smile public API

Feed and status share one ten-second copy of the Wishes; the reasons are in [gift-a-smile.md](gift-a-smile.md#public-api).
