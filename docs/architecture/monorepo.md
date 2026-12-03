# Monorepo

> **Load when**: new workspace, Turborepo, Dockerfile, build topology, production server, slow responses or idle timeouts.
> **Related**: `data-layer.md`, `jobs.md`, `project-structure.md`

Turborepo with Bun workspaces. `project-structure.md` maps the packages.

## Adding a workspace

Add `COPY packages/<name>/package.json packages/<name>/` to the `Dockerfile` copy layer before `RUN bun install`, or the Docker build breaks.

## Remote cache

Turbo's remote cache is a self-hosted [turborepo-remote-cache](https://github.com/ducktors/turborepo-remote-cache) at `cache.thari.in`, a Dokploy compose service on local disk that drops artifacts after 7 days. Artifacts are signed, so the server and every client share `TURBO_REMOTE_CACHE_SIGNATURE_KEY`; an unsigned or wrongly signed artifact is a miss. `TURBO_TOKEN` and the key live in `.env` and GitHub secrets. Without them, as in fork PRs, Turbo warns and builds.

A cache hit is only as safe as the task's declared inputs, so a task that reads anything outside its workspace's tracked files must list it in `turbo.json`:

- `check:compiler` compiles each file on its own, so imported workspaces are not inputs.
- `test:unit` depends on `transit`, so a workspace's tests rerun when a workspace it imports changes. Suites load the root `.env` and `.env.worktree`, so both are inputs; this also keeps local and CI results apart, since CI's `.env` is `.github/ci.env`.
- Many tests read today's date, so a cached pass can go stale with no input change. CI forces the unit-test run on everything but pull requests, so a date-dependent failure surfaces on master.
- The root `package.json` depends on several workspaces for its scripts, and Turbo folds those workspaces and their dependencies into the global hash. A change to any of them misses every task; only web, `e2e` and `editor` change on their own.

## KeySeal packages

`@keyseal/server` and `@keyseal/browser` are published from the KeySeal repository. Their versions move together with the job store schema in `packages/db` when the adapter contract changes.

## Docker build

- `bun install` runs with `--ignore-scripts`. `@rocicorp/zero-sqlite3` would otherwise compile a native addon, and the slim image has no Python or g++. The web build and migrator never load it.
- zero-cache runs from the `rocicorp/zero` image. Keep it on the same minor as the `@rocicorp/zero` catalog version.
- The production image has no `node_modules` beyond React, so the migrator ships as `bun build` bundles. A new import in `migrate.ts` or `prepare-publication.ts` is bundled automatically; a new file either reads at runtime must be copied in the `migrate-bundle` stage.

## Web compilation

The startup chunk takes precedence over the authenticated layout's chunk so shared helpers cannot pull the private shell into public startup. Avoid package-wide vendor groups: they capture shared dependencies and pull lazy features into startup. Check the emitted import graph and cold-load requests before changing grouping.

Keep permission hooks shared by lists and editors outside editor modules; importing a small hook from an editor pulls the editor's form dependencies into list navigation.

The origin compresses assets and streamed HTML itself, without relying on a CDN. Keep the compression E2E check when changing asset serving; compression must preserve stream errors, cancellation and response headers. Source-map processing must follow the [asset finalization rules](observability.md#posthog). The body-font preload sits after the inlined CSS so it does not compete with it; other fonts load when used.

`apps/web/vite.config.ts` excludes ReUI's `data-grid-table.tsx` and `data-grid-table-dnd.tsx` from React Compiler. They read column widths and pin offsets through stable references to mutable TanStack state, so compiler caching leaves stale geometry after resizing or pinning. Keep the exclusion until upstream is compiler-safe, and verify changes against real browser geometry. The same applies to compiled app components: TanStack keeps a `row` object stable when its expanded or selected state changes, so pass `row.getIsExpanded()` in as a prop rather than reading it inside the component.

The compiler runs on `@babel/core` 7 (`react-compiler-preset.test.ts` asserts it): compiler 1.0 reads Babel 7 ASTs and on Babel 8 skips every component with a destructuring default. The build skips a component silently, so `bun run check` runs `check:compiler`, which fails on any skipped component or hook in `apps/web/src`; the pre-commit hook runs it on staged web sources. Common bail-outs and their fixes:

- `try` with `finally` or without `catch`, a `?:`, `&&` or `?.` inside `try`, or `throw` inside `try`: chain `.then`, `.catch` and `.finally` on the promise, or move the body into a module-level async function.
- A read of a binding declared further down: move the declaration up.
- `ref.current = value` during render: use `useEventCallback`.
- `import()` in a component: a module-level loader.
- `++` on a variable a closure captures: reassign instead.

Leave memoization to the compiler and confirm in the compiled output that the value is cached. Keep `useMemo` where it is not, and where the compiler merges an expensive value into a wider cache scope; `data-table-wrapper.tsx` keeps both kinds.

## Production server

Production runs Nitro's `bun` preset on `Bun.serve`, which drops a request that moves no bytes for 10 seconds by default. That would cut a download that builds a file first or a server function running a long query, so `apps/web/server/middleware/idle-timeout.ts` raises it to Bun's maximum. Cloudflare returns a 524 when the origin sends nothing for 100 seconds, so in practice a handler must send bytes within 100 seconds or move the work to a job. Vite's dev server has no such timeout, so check a slow path against a built server (`bun run build`, then `bun run start`).

On SIGTERM, srvx lets open requests finish for `SERVER_SHUTDOWN_TIMEOUT` seconds. Production sets it to 100, Cloudflare's limit, with the container's stop grace period above that, so a deploy doesn't cut a running download.

## Dev tooling

Keep the TanStack Devtools Vite plugin disabled until its event endpoint authenticates callers and its package installer avoids shell interpolation. The browser-only router and form panels can run without that server plugin.

`.boat/` holds the scripts `boat-kit` runs in boat.dev sandboxes; the sandbox uses a system Postgres, so `db:start` is skipped there. `boat-kit start [branch]` gives a sandbox with the dev app running, and `boat-kit forward <id>` brings it to `localhost:3001`. See [.boat/README.md](../../.boat/README.md).
