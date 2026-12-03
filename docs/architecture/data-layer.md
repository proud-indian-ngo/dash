# Data layer: Zero and Drizzle

> **Load when**: Zero mutators or queries, Drizzle schema, sync, connection pools, route preloads, optimistic updates, money columns, jsonb.
> **Related**: `auth.md`, `authorization.md`, `jobs.md`, `.agents/skills/query-performance/SKILL.md`, `docs/query-performance-audit.md`

## IDs

Every primary key is a UUIDv7 from the `uuidv7` package, generated in the app before insert, because it is time-ordered and B-tree friendly. Never use `crypto.randomUUID()` or `gen_random_uuid()`.

## Schema

Drizzle is the source of truth. `bun run zero:generate` builds the client schema from `packages/zero/drizzle-zero.config.ts`, which selects synced tables and columns explicitly.

- Tables that must never reach the browser stay out of the barrel: `social_api_token` and everything under `packages/db/src/schema/private/`. User relations sync only `id`, `name`, `image` and `role`; private fields go through authorized server reads.
- Leaving a table out of the TypeScript schema does **not** stop replication. The `pi_dash_public` publication enforces the table and column allow-list; it is prepared before Zero starts in development, CI and production. Never combine it with a broader publication.
- A migration that drops a synced column must first `ALTER PUBLICATION pi_dash_public DROP TABLE` that table, guarded by `pg_publication_tables`: Postgres refuses to drop a published column, and fresh CI databases never catch it. Preparation adds the table back after migrations. See [deployment](../../DEPLOYMENT.md#zero-cache) for cutover.
- `private/` tables also live in the Postgres schema `private`, which the publication (scoped to `public`) never replicates.
- Every new table gets idempotent seed records in `scripts/seed.ts`. Transient queue and log tables are exempt.

### jsonb

Import `jsonb` from `packages/db/src/schema/jsonb.ts`, never from `drizzle-orm/pg-core`. With the Bun SQL driver, Drizzle's built-in column JSON-encodes the value and Bun encodes it again, so objects land as jsonb strings. Drizzle reads hide this, but Zero syncs the raw column and clients get a string. In raw SQL, bind JSON as `${JSON.stringify(value)}::text::jsonb`, not `::jsonb`.

### Dates

`timestamp` columns (without time zone) hold UTC, so the Postgres session time zone must be UTC or `now()` and column defaults write India time. Production sets `-c timezone=UTC` because the container's `TZ` is Asia/Kolkata and `initdb` copied it into `postgresql.conf`. SQL that needs an India day converts with `at time zone 'UTC' at time zone 'Asia/Kolkata'`.

Zero syncs a Postgres `date` column as the epoch of UTC midnight. A date picker's value is local midnight, which in India is 18:30 UTC the day before, so passing `getTime()` to a mutator stores the previous day. Convert with the helpers in `apps/web/src/lib/local-date.ts`. Mutators compare such a day with `todayInKolkata`, not `Date.now()`.

### Money

Money is integer paise in `bigint` columns named `*_paise`, read and synced as `number`; helpers are in `@pi-dash/shared/money`. Never divide by 100 to compute; divide only to compare with a rupee value a person typed. PostgreSQL returns `sum()` over `bigint` as a numeric string, so convert and range-check it (as `sumToPaise` does).

## Mutators

Defined in `packages/zero/src/mutators/`. The same code runs twice: optimistically on the client against the local replica, then authoritatively on the server (`/api/zero/mutate`) against Postgres. Only the server pass has `ctx.asyncTasks`; notification and WhatsApp tasks pushed there run after commit.

Mutators ship to the client, so server-only packages (`@pi-dash/jobs`, `@pi-dash/db`, `@pi-dash/env/server`, `drizzle-orm`, `bun` and the like) load with dynamic `import()` behind `tx.location === "server"`. A static import leaks them into the client bundle.

Time rules (whether something has started or ended, a deadline, a window, an expiry) are judged by the server's clock on the server pass. A client-supplied `now` only decides the optimistic run and stamps records, so a client with a wrong clock can't get past a rule. The one exception, `saveUpcomingSessionsBefore`, only chooses which rows a series split saves first and refuses nothing.

Checks that need rows the client may not hold (for example, that a referenced donor, account or fund is active) run only on the server pass. Permission helpers are covered in `authorization.md`.

## Queries

Defined in `packages/zero/src/queries/`. The client reads its local replica instantly; the server resolves through `/api/zero/query`, and its authorization is authoritative.

## Sync

`zero-cache` tails the Postgres WAL through `ZERO_UPSTREAM_DB`, which must be unpooled.

`ZeroProvider` mounts only in authenticated runtimes; public routes stay server-renderable without Zero. The standalone policy-acceptance route owns its own runtime because it bypasses the app layout's policy guard. Zero's React bindings do not support SSR hydration, and server ZQL is not a substitute. Router preloads must tolerate an absent Zero instance before initialization and between runtimes.

## Connection pools

The Drizzle pool (shared with Better Auth) and the pg-boss pool are cached on `globalThis` so Vite SSR HMR does not leak a pool per reload and exhaust `max_connections`; a `startWorker` guard stops duplicate job workers. Pool sizes must fit together with zero-cache within `max_connections=300`. A rolling deploy runs two web containers for a moment, so the web pools count twice: the default of 100 ran out once a second web started.

## Connection errors and logout

- `ZeroConnectionMonitor` handles connection state for the whole app; individual queries do no error handling. On `error` it reconnects, because Zero itself stops retrying and some server errors are transient (a reload racing the previous connection can drop shared query work).
- Logout calls `zero.delete()` before signing out, to clear IndexedDB.

## Route preloads

- Loaders call `preloadRouteQuery` (`apps/web/src/lib/route-preload.ts`), which releases its reference on completion, abort or timeout. Mounted hooks hold their own references, so releasing a preload does not unsubscribe the page. Route preloads must never retain references indefinitely.
- Router preloading is intent-based (hover, focus). Showing a link or touch-scrolling past a row starts no query.
- After Zero connects, common destinations warm their route code only, never guards or loaders, and only when the browser is idle and the connection is not data-saving.
- Broad query results are deliberate: they enable instant local filtering and warm navigation. Visible row count alone does not prove overfetching.

## Query shapes

Rules for changing relationships, preloads and indexes are in `.agents/skills/query-performance/SKILL.md`; measurements and rejected hypotheses are in `docs/query-performance-audit.md`. Deliberate shapes whose reason is not in the query code:

- Event detail subscribes to aggregate feedback only for feedback managers; participants fetch their own through a server function.
- Income queries share one root guard, `canSeeIncome`, so manage-only roles can pick givers. `contribution.list` is bounded at 5,000 rows so this year's stat chips always see the whole year, and joins `project` only for `finance.view` because project rows carry sponsor and budget terms.
- Org account and fund queries sync names only; bank details never sync. Import rows, external identities and collection events live in the `private` schema and are read only through server functions.

## Measuring

Run `bun run zero:analyze` with `ZERO_CACHE_URL` and `COOKIE` or `ZERO_AUTH_TOKEN`; production also needs `ZERO_ADMIN_PASSWORD`. Never put these values in reports. Profiles are read at the top of `packages/zero/scripts/analyze.ts`.

Compare server hydration separately from total hydration, and active subscriptions separately from TTL-retained queries. Use identical data, account and navigation before and after, and profile restricted roles separately. Add indexes or trim graphs only when measured plans justify it. See Zero's [query guidance](https://zero.rocicorp.dev/docs/queries) and [analyzer docs](https://zero.rocicorp.dev/docs/debug/analyze-query-cli).
