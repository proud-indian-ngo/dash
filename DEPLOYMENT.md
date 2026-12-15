# Deployment

## Prerequisites

| Requirement | Version |
|---|---|
| Node.js | `>=20`, for zero-cache and build tools |
| PostgreSQL | `>=17` with `wal_level=logical`; Compose and production use 18 |
| Docker | Local Postgres and the WhatsApp gateway |

External services: Cloudflare R2, Resend, Immich, the self-hosted GoWA WhatsApp gateway, Meta's WhatsApp Cloud API and Razorpay. Each is optional unless its variables are marked required below.

## Environment variables

Locally, copy `.env.sample` to `.env`. In production, web is a Dokploy Application with its own environment, and the other services read `docker-compose.prod.yml` ([Web app](#web-app)). The contracts are `packages/env/src/server.ts` and `web.ts` ([loading](docs/architecture/env-and-secrets.md)). "Prod" means required with `NODE_ENV=production`. An empty string counts as unset.

### Core, auth and encryption

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `BETTER_AUTH_SECRET` | Yes | Session secret |
| `BETTER_AUTH_URL` | Yes | Auth base URL, also the base of the public events feed's `signUpUrl`. The website accepts only `https://dash.proudindian.ngo/` links, so production must use that origin |
| `CORS_ORIGIN` | Yes | Usually `BETTER_AUTH_URL` |
| `DATA_ENCRYPTION_KEY` | Prod | `openssl rand -base64 32`. Encrypts PANs and bank and UPI details, and keys import hashes and receipt QR links; without it nobody can save a payout account. Never change it once data exists. Scripts that write encrypted values must use the production key |
| `COOKIE_DOMAIN` | No | Cross-subdomain cookie domain |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | No | Account for `bun run auth:seed-admin` |
| `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY` | Prod | [Turnstile](docs/architecture/auth.md#bot-checks) keys |
| `EVENT_SIGNUP_LINK_SECRET` | No | `openssl rand -hex 32`. Signs [event sign-up links](docs/architecture/auth.md#link-parameters); unset turns them off. Rotating it invalidates every link handed out |
| `APP_URL` | No | URL in notification footers and receipt QR codes (else `BETTER_AUTH_URL`); keep it serving `/verify/r/*` |
| `APP_NAME`, `VITE_APP_NAME` | No | Server and browser app name |
| `OPENAI_APPS_CHALLENGE` | No | Domain token from the ChatGPT plugin portal, served at `/.well-known/openai-apps-challenge` ([assistants](docs/architecture/assistants.md#directory-listings)) |
| `PHOTO_NOTIFICATION_DELAY_SECONDS` | No | Photo notification batching window |

### Zero

| Variable | Required | Purpose |
|---|---|---|
| `VITE_ZERO_URL` | Yes | Public zero-cache URL that browsers connect to; build argument too |
| `ZERO_UPSTREAM_DB` | Yes (zero-cache) | Unpooled PostgreSQL URL for logical replication |
| `ZERO_APP_PUBLICATIONS` | Yes (zero-cache) | Must be `pi_dash_public`; excludes private user fields and auth tables |
| `ZERO_MUTATE_URL`, `ZERO_QUERY_URL` | Yes (zero-cache) | Web app's `/api/zero/mutate` and `/api/zero/query` |
| `ZERO_MUTATE_FORWARD_COOKIES`, `ZERO_QUERY_FORWARD_COOKIES` | No | Forward session cookies |
| `ZERO_AUTH_REQUIRE_SERVER_USER_ID` | Prod | `true`: zero-cache refuses a client whose claimed user ID differs from the one `/query` and `/mutate` return from the session |
| `ZERO_ADMIN_PASSWORD` | Prod | zero-cache admin password |
| `ZERO_OPERATOR_PASSWORD` | No | Basic-auth password for `/statz`, `/profz` and `/plannerz`; unlike the admin password, it cannot read application data |
| `ZERO_LOG_LEVEL`, `ZERO_REPLICA_FILE` | No | Log level; SQLite replica path |
| `ZERO_LITESTREAM_BACKUP_URL`, `ZERO_LITESTREAM_ENDPOINT`, `ZERO_LITESTREAM_ACCESS_KEY_ID`, `ZERO_LITESTREAM_SECRET_ACCESS_KEY` | No | Replica backup: `s3://<bucket>/v1/` (a folder ending in `/`), `https://<account>.r2.cloudflarestorage.com`, and an R2 token for that bucket only. Unset, there is no backup |
| `ZERO_QUERY_HYDRATION_STATS` | No | Row counts on slow-hydration warnings; keep `false` |

### Email (Resend)

`RESEND_API_KEY` and `EMAIL_FROM` are required in production. With the key unset, email is skipped and auth links are logged. `RESEND_WEBHOOK_SECRET` is optional.

### Storage (Cloudflare R2)

| Variable | Required | Purpose |
|---|---|---|
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Yes | R2 credentials and bucket |
| `R2_KEY_PREFIX` | Yes | Upload key prefix, e.g. `attachments` |
| `R2_ENDPOINT` | No | S3 endpoint override for the E2E fake; unset in production |
| `R2_BACKUP_BUCKET_NAME`, `R2_BACKUP_ACCESS_KEY`, `R2_BACKUP_SECRET_ACCESS_KEY` | No | Nightly backup: a second bucket in the same account and an Object Read & Write token for that bucket only. Unset, R2 is not backed up ([backups.md](docs/backups.md#files-in-r2)) |
| `VITE_CDN_URL` | Yes | Old public CDN origin, used to recognise legacy media references ([upgrade notes](docs/upgrade-notes.md#private-media-cutover)) |

### Avatars and cash vouchers

| Variable | Required | Purpose |
|---|---|---|
| `AVATAR_FALLBACK_SEED` | Yes | Seed for the generated DiceBear avatars |
| `VOUCHER_ORG_*`, `VOUCHER_FINANCE_ADMIN_NAME` | Yes | Organisation and finance admin details printed on cash vouchers |

The treasurer signature (`packages/pdf/assets/signature.png`) is bundled at build time. The cash-voucher limit is a setting (Settings → Programmes).

### WhatsApp gateway (GoWA)

| Variable | Required | Purpose |
|---|---|---|
| `WHATSAPP_WEBHOOK_SECRET` | Yes | Shared with the gateway; validates its webhook calls |
| `WHATSAPP_API_URL` | No | Gateway URL; unset disables the gateway |
| `WHATSAPP_AUTH_USER`, `WHATSAPP_AUTH_PASS` | No | Gateway basic auth |

### WhatsApp Cloud API

All optional. See [Switching WhatsApp to the Cloud API](#switching-whatsapp-to-the-cloud-api).

| Variable | Where to find it |
|---|---|
| `WHATSAPP_CLOUD_ACCESS_TOKEN` | System user token, expiry Never, permissions `whatsapp_business_messaging` and `whatsapp_business_management` |
| `WHATSAPP_CLOUD_PHONE_NUMBER_ID` | WhatsApp → API Setup (the ID, not the number) |
| `WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID` | The WhatsApp Business Account ID, not the portfolio ID; also used by `bun run whatsapp:templates` |
| `WHATSAPP_CLOUD_APP_SECRET` | App settings → Basic |
| `WHATSAPP_CLOUD_VERIFY_TOKEN` | Any random string, also entered as the webhook verify token in Meta |
| `WHATSAPP_CLOUD_GRAPH_VERSION` | Graph API version; defaults to the one in `packages/env/src/server.ts` |

### Immich

| Variable | Required | Purpose |
|---|---|---|
| `VITE_IMMICH_URL` | No | Public Immich URL; unset disables photos |
| `IMMICH_API_KEY` | No | Immich API key |
| `IMMICH_INTERNAL_URL` | No | Direct URL for server jobs, e.g. `http://immich-server:2283`, to avoid Cloudflare's 100 MB body limit; else `VITE_IMMICH_URL` |

### Razorpay

All optional. Ingestion needs both `RAZORPAY_KEY_ID` and `RAZORPAY_WEBHOOK_SECRET`; without the secret the webhook answers 404. Settlements and "Import past payments" also need `RAZORPAY_KEY_SECRET`. So does the Gift a Smile checkout, which creates orders, captures and refunds: the live key's IP allowlist must include the server's outbound address, the webhook must send `payment.authorized`, `payment.captured`, `order.paid` and `refund.processed`, and the Turnstile widget behind `TURNSTILE_SECRET_KEY` must list the website's hostname.

### Social API and website

| Variable | Required | Purpose |
|---|---|---|
| `SOCIAL_MEDIA_SIGNING_SECRET` | No | `openssl rand -hex 32`. Signs 36-hour photo links; rotating it invalidates issued links |
| `WEBSITE_DISPATCH_TOKEN` | No | Fine-grained GitHub token for `proud-indian-ngo/website` only, Contents read and write. Lets `sync-public-events-deploy` send `events-changed` when the public events feed changes, and `sync-gift-a-smile-deploy` send `gift-a-smile-changed` when the wishlist feed changes |
| `WEBSITE_ORIGIN` | No | The public website's origin when it is not `https://proudindian.ngo`. The only origin `/api/gift-a-smile` allows in production |

### Governance

| Variable | Required | Purpose |
|---|---|---|
| `SIGNING_SERVICE_URL` | Yes | Signing service URL (`http://pi-dash-signing:8080` in production). Without it, circulars, minutes, declarations and signed uploads fail |
| `SIGNING_SERVICE_TOKEN` | Yes | Shared bearer token, `openssl rand -base64 32`. Both sides refuse to boot with one under 32 characters (the service also needs 10 distinct) |
| `LEEGALITY_API_URL`, `LEEGALITY_AUTH_TOKEN` | No | Aadhaar eSign for circulars, minutes, declarations and utilisation certificates: `https://app1.leegality.com` and the token from Leegality's Settings > API. Unset, signing is DSC only. Every signature is billed |

### Observability

| Variable | Required | Purpose |
|---|---|---|
| `APP_ENV` | No | Environment on logs and PostHog events; production sets `production`, and `VITE_APP_ENV` to match as a build argument |
| `APP_RELEASE` | No | Commit SHA on logs and errors. The Docker build reads it, and `VITE_APP_RELEASE`, from `.git` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No | OTLP logs endpoint, used only when `POSTHOG_API_KEY` is unset |
| `POSTHOG_API_KEY`, `POSTHOG_HOST` | No | Server key. Exports logs to PostHog over OTLP (overriding `OTEL_EXPORTER_OTLP_ENDPOINT`) and server errors to Error Tracking |
| `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, `POSTHOG_APP_HOST` | No | Lets account erasure delete the PostHog person ([PostHog](docs/architecture/observability.md#posthog)). Key: a personal API key with `person:write`, scoped to project `386098` |
| `OTEL_SERVICE_NAME` | No | Service name on server logs |
| `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST` | No | Browser pageviews and exception capture; unset disables them. Turn on **Discard client IP data** in the PostHog project |
| `POSTHOG_CLI_API_KEY`, `POSTHOG_CLI_PROJECT_ID` | No | Build only: [source map](docs/architecture/observability.md#posthog) upload for project `386098`. Key: a personal API key with `error_tracking:write`, passed as the BuildKit secret `posthog_cli_api_key`. Secrets are outside BuildKit's cache key, so a new key or a failed upload takes effect only on the next new commit; a rebuilt commit shows the step `CACHED` |
| `ZERO_OTEL_LOGS_EXPORTER`, `ZERO_OTEL_LOGS_ENDPOINT`, `ZERO_OTEL_HEADERS` | No | zero-cache log export; default `none`. For PostHog: `otlp`, `<host>/i/v1/logs`, `Authorization=Bearer <phc_ project token>` |
| `ZERO_OTEL_METRICS_EXPORTER`, `ZERO_OTEL_METRICS_ENDPOINT` | No | zero-cache metric export; default `none`. For PostHog (enable Metrics in the project first): `otlp`, `<host>/i/v1/metrics`. Shares `ZERO_OTEL_HEADERS`, so that key must be the `phc_` project token |

### Production Compose and tooling

| Variable | Used by | Purpose |
|---|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Prod Compose | Postgres credentials; Compose builds zero-cache's database URLs from them, and web's `DATABASE_URL` uses host `pi-dash-postgres` |
| `TS_AUTHKEY` | Prod Compose | Tailscale sidecar for Postgres |
| `WEB_INTERNAL_URL` | Prod Compose | Required: the web Application's service URL, `http://<app name>:3000`, for zero-cache's mutate and query calls |
| `DEV_DB_HOST`, `DEV_DB_PASSWORD` | Development | Local Postgres; required when `NODE_ENV=development` |
| `DEV_WEB_PORT`, `ZERO_PORT`, `WORKTREE_ID`, `ZERO_APP_ID` | Development | Worktree ports and IDs |
| `SKIP_VALIDATION`, `VITE_E2E` | Build, E2E | Skip validation; skip `.env.worktree` |

E2E credentials and `*_TEST_DATABASE_URL` variables are test settings, not deployment ones.

## Database setup

Zero needs `wal_level=logical` and an unpooled `ZERO_UPSTREAM_DB`; the local Compose file already sets the former.

Production Compose loads `pg_stat_statements`; changing its settings needs a Postgres restart. Then run once as an administrator:

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SELECT count(*) FROM pg_stat_statements;
```

Migrate with `bun run db:migrate`; `db:push` is for local development only. The web container migrates and prepares the Zero publication before listening; if that fails it exits, and the rolling deploy keeps the old container. Keep schema changes Zero-compatible: add columns with defaults, deploy, then drop old columns in a later release. A migration that drops a column the old build reads ships with the regenerated Zero schema and web build; stop old app and Zero workers first.

Seed the admin with `bun run auth:seed-admin` (idempotent) and `ADMIN_EMAIL` and `ADMIN_PASSWORD` set.

## Build

In Docker, `VITE_*` variables are build arguments. Pin `rocicorp/zero` in `docker-compose.prod.yml` to the same minor as the `@rocicorp/zero` catalog version. Image stages: [monorepo.md](docs/architecture/monorepo.md#docker-build).

## Running

### Web app

Web runs as a Dokploy Application, outside Compose, so Swarm can replace it without downtime. It builds the Dockerfile's `production` stage with the `VITE_*` and `POSTHOG_CLI_PROJECT_ID` build arguments and the `posthog_cli_api_key` build secret, and deploys on every push. Swarm settings: update order `start-first` with `FailureAction: rollback`, so the old container serves until the new one is healthy, and a 110-second stop grace period above `SERVER_SHUTDOWN_TIMEOUT=100` ([production server](docs/architecture/monorepo.md#production-server)). It listens on port 3000.

The health check is `/api/version`, which skips the database. A failing task leaves Traefik's routing and is replaced, so checking `/api/health` would let a Postgres restart take web down; use `/api/health` for monitoring only.

Web joins the shared `dokploy-network` and reaches Postgres at `pi-dash-postgres:5432` and signing at `pi-dash-signing:8080`; those aliases must stay unique across Dokploy projects. A new runtime variable goes in the Application's environment.

The Compose stack doesn't auto-deploy. Deploy it by hand, before web, for signing changes, a variable another service reads, or a Postgres, Tailscale or zero-cache tag. A Zero upgrade takes two PRs: the `rocicorp/zero` tag first, deployed, then the `@rocicorp/zero` catalog bump.

Hashed chunks under `/assets/*` are cached `immutable` for a year; a missing chunk returns 404 with `no-store` and the client reloads once. The error screen's Reload calls `/api/clear-cache` first, whose `Clear-Site-Data: "cache"` drops a chunk the browser cached broken, since phones have no hard refresh. Proxies must pass that header through. If an upstream cache kept a bad `/assets/*` response, purge it.

### Zero cache

zero-cache runs separately (the `rocicorp/zero` image in production) with the `ZERO_*` variables. It serves WebSockets on port 4848.

The web container prepares the `pi_dash_public` publication from the generated Zero schema after migrating. A custom start must run `bun packages/zero/scripts/prepare-publication.ts` against the upstream database itself. The client schema alone cannot hide columns, so never keep a broader publication alongside this one. Changing publications rebuilds the replica, which can stall replication; let initialization finish before serving traffic. Old clients that need removed private fields must reload.

zero-cache logs slow hydrations and advancements (over 100 ms), planner warnings for reads no index covers, and per-minute `query-stats` ranking query shapes, with literals redacted. For row counts on the slow warnings, set `ZERO_QUERY_HYDRATION_STATS=true`, redeploy zero-cache, then set it back to `false`.

With `ZERO_LITESTREAM_BACKUP_URL` set, zero-cache backs its replica up to R2 and restores from it when the volume is empty. Zero acknowledges replication only once a change is in the backup, so while R2 is unreachable Postgres keeps WAL for the slot. `/api/health/replication` returns 503 when a slot holds over 1 GiB of WAL or has been inactive for 15 minutes, so a monitor catches an R2 outage or an abandoned slot. Changing the URL or bucket starts a fresh backup. A multi-node zero-cache needs the backup, because its view-syncers restore from it.

Turning backup on needs a fresh replica. A replica built without backup crash-loops zero-cache (`database is locked: journal_mode = delete`), because backup mode serves from a separate copy and can't convert the open file. Stop zero-cache, delete `zero.db*` from its volume, then deploy so it resyncs. The resync leaves the old replication slot inactive and holding WAL; drop it with `pg_drop_replication_slot` once the new slot is active.

### Signing service

The `signing` service is the generic KeySeal image with `services/signing-plugin` installed; only web reaches it. Deploy Compose before merging a web change that needs new signing behaviour. It needs outbound access to the timestamp authorities in `SIGNING_TSA_URL` (tried in order; `none` disables them) and, with `SIGNING_ALLOW_FETCHING=true`, to revocation data.

The KeySeal helper calls `APP_URL` (or `BETTER_AUTH_URL`), which must be `https` on a domain name. Raising `MIN_HELPER_VERSION` in `apps/web/src/lib/governance/signing-jobs.ts` makes trustees update the helper before they can sign, so raise it only once that release exists in the KeySeal repository.

### WhatsApp gateway (optional)

GoWA runs outside this repo's Compose files. Point `WHATSAPP_API_URL` and `WHATSAPP_AUTH_*` at it, and configure the gateway with:

- Webhook URL `<app>/api/whatsapp/webhook` and secret `WHATSAPP_WEBHOOK_SECRET`.
- Webhook events `message,message.ack`. Poll votes arrive in `message` (the app reads `payload.poll`; `message.poll_vote` won't do), and delivery and read receipts in `message.ack`.
- For a gateway in Docker posting to a local dev server, run `bun run --cwd apps/web dev --host 0.0.0.0` so it reaches `host.docker.internal:${DEV_WEB_PORT:-3001}`.

### Switching WhatsApp to the Cloud API

Messages stay on the gateway until both `WHATSAPP_CLOUD_ACCESS_TOKEN` and `WHATSAPP_CLOUD_PHONE_NUMBER_ID` are set. Switch in this order:

1. Check every template is approved with `bun run whatsapp:templates status`; unapproved ones are not sent.
2. Use a number that is neither the gateway's number nor registered in the WhatsApp or WhatsApp Business app.
3. Set `WHATSAPP_CLOUD_APP_SECRET`, `WHATSAPP_CLOUD_VERIFY_TOKEN` and `WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID`, then deploy.
4. In Meta's WhatsApp → Configuration page, register `https://<APP_URL>/api/whatsapp/cloud/webhook` with the same verify token and subscribe to `messages`.
5. Set `WHATSAPP_CLOUD_ACCESS_TOKEN` and `WHATSAPP_CLOUD_PHONE_NUMBER_ID`, and redeploy.

Template buttons link to production `APP_URL`, so keep `WHATSAPP_CLOUD_PHONE_NUMBER_ID` out of staging and local environments.

## Production checklist

- [ ] PostgreSQL has `wal_level=logical`; `ZERO_UPSTREAM_DB` is unpooled
- [ ] Every required variable is set; the app refuses to start otherwise
- [ ] Migrations applied (`bun run db:migrate`) and admin seeded (`bun run auth:seed-admin`)
- [ ] zero-cache's `ZERO_MUTATE_URL` and `ZERO_QUERY_URL` reach the web app; `VITE_ZERO_URL` is public
- [ ] `BETTER_AUTH_URL` and `CORS_ORIGIN` match the production domain
- [ ] Resend domain verified (SPF and DKIM). Webhook to `https://<app-host>/api/email/webhook` with events `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed` and `email.suppressed`, its secret in `RESEND_WEBHOOK_SECRET`
- [ ] R2 bucket created, with a lifecycle rule expiring `<R2_KEY_PREFIX>/<surface>/tmp/` after 24 hours for each surface in `PROTECTED_UPLOAD_SUBFOLDERS` (`apps/web/src/lib/temporary-upload.ts`). Durable keys must not expire
- [ ] R2 backup bucket created with no lifecycle rules, and its `R2_BACKUP_*` variables set ([backups.md](docs/backups.md#files-in-r2))
- [ ] [Organisation accounts](docs/upgrade-notes.md#organisation-accounts), [books and receipts](docs/upgrade-notes.md#books-and-receipts) and, if used, [Razorpay](docs/upgrade-notes.md#razorpay-setup) set up
- [ ] WhatsApp gateway paired and Immich reachable, if used
- [ ] Social pipeline, if used: `SOCIAL_MEDIA_SIGNING_SECRET` set, token created with `bun run social:token create social-artifacts --scopes events:read,photos:read,signups:read,social:write`, and app_config `social_approver_user_id` names the digest recipient ([social-api.md](docs/architecture/social-api.md))
- [ ] Website rebuilds, if wanted: `WEBSITE_DISPATCH_TOKEN` set; the website's `PUBLIC_EVENTS_URL` is `https://dash.proudindian.ngo/api/public/events`, and its deploy workflow listens for `events-changed` and `gift-a-smile-changed`
- [ ] Any upstream cache respects origin `Cache-Control` on `/assets/*`
- [ ] The web domain is on the Dokploy Application, port 3000; no web host port is published
- [ ] Traefik's `forwardedHeaders.trustedIPs` lists Cloudflare's IPv4 and IPv6 ranges, matching `apps/web/src/lib/client-ip.ts` ([rate limiter](docs/architecture/caching.md#rate-limiter)); `insecure` and `notAppendXForwardedFor` stay false. Until it lists the IPv6 ranges, the origin has no AAAA record
- [ ] The origin accepts web traffic only from Cloudflare, whose peers may set `X-Forwarded-For`. `cf-origin-firewall` on the host enforces it (Docker bypasses `ufw`), so every site there needs a proxied record; keep its ranges current

## Backups and restore

See [backups.md](docs/backups.md). Access, reviews, leavers and incidents are in the [security policy](docs/security-policy.md).

## Postgres major upgrades

The official `postgres` image can't open an older major's data. For the upgrade, swap in the community `pgautoupgrade/pgautoupgrade:<n>-trixie` image: it upgrades the volume in place with `pg_upgrade --link`, reindexes, then serves normally. Use `-trixie`, since Alpine's musl collations differ from the glibc ones the data has. A successful upgrade deletes the old major's directory, so the backup is the only way back.

1. Stop web, then zero-cache once it has caught up. `pg_upgrade` refuses a logical replication slot that hasn't consumed all WAL, so nothing may write. A stale slot, such as a dev worktree's, can be dropped instead; zero-cache then resyncs.
2. Take a backup from the Backups tab in Dokploy.
3. Deploy the Compose stack with the `pgautoupgrade` image and watch the Postgres log for `Upgrade to PostgreSQL <n> complete`. An interrupted upgrade leaves the old data untouched but refuses to start until `/var/lib/postgresql/<n>` is deleted.
4. Start zero-cache, then web. zero-cache resumes on its existing replica.
5. Set the image back to `postgres:<n>.<minor>` and redeploy. Both images run the same build, so this is a plain restart.

The reindex skips the `grant_agreement` exclusion index, which can't be rebuilt concurrently. It indexes no collatable columns, so it needs no rebuild.

## Troubleshooting

### Clients stuck loading or not syncing

zero-cache is down or its replica is wedged. Check its logs and `/keepalive`, `wal_level=logical`, an unpooled `ZERO_UPSTREAM_DB`, and that `ZERO_MUTATE_URL` and `ZERO_QUERY_URL` reach web. If all are fine, stop zero-cache, delete `/data/zero.db*` and start it.

### Jobs failing or stuck

Use the Jobs page (`jobs.manage`). Failed jobs are also copied to the `dead-letter` queue, which nothing processes; retry the original instead ([jobs.md](docs/architecture/jobs.md)).

### Razorpay payments missing

Start at Settings → Integrations. A 401 in Razorpay's webhook log means `RAZORPAY_WEBHOOK_SECRET` differs between Razorpay and the dashboard. Rows waiting as `sync_failed` or `queued` re-sync on the 6-hourly reconcile or "Sync now"; `no_clearing_account` clears once a clearing account is saved.

### WhatsApp not delivered

On the Cloud API, run `bun run whatsapp:templates status`; unapproved templates are not sent, and permanent errors leave the send log row `failed` with Meta's code. Groups, polls and scheduled messages always use GoWA, so check it is paired. See [notifications.md](docs/architecture/notifications.md).

### Email not arriving

A bounce or complaint suppressed the address; a `users.edit` holder chooses Resume email on the user sheet. With `RESEND_API_KEY` unset, logs show `email_not_configured`.

### "Saved with a different encryption key"

The log reason is `encrypted_value_unreadable`: the value was encrypted under another `DATA_ENCRYPTION_KEY`. Re-encrypt it under the production key; re-key tooling is in git history. Command-line variables override `.env` and `.env.worktree`, so check a script's target before running it.

### Books show "Waiting to post"

Fix the reason shown on each waiting record, then choose Post pending ([finance-books.md](docs/architecture/finance-books.md#posting-runs-and-waiting-to-post)).
