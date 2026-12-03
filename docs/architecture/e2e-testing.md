# E2E Testing

> **Load when**: `packages/e2e`, Playwright, `run-e2e.sh`, E2E seeding and DB isolation, which specs CI selects, sharding, flaky tests, performance benchmarks.
> **Related**: `env-and-secrets.md`, [query performance audit](../query-performance-audit.md). Writing conventions (selectors, fixtures, page objects, when to add a spec) are in `.agents/skills/e2e-testing/SKILL.md`.

## Commands

| Command | What it does |
|---|---|
| `cd packages/e2e && bash run-e2e.sh tests/<spec>.spec.ts` | One spec; paths are relative to `packages/e2e/`. Extra arguments go to `playwright test` |
| `E2E_SERVER=dev bash packages/e2e/run-e2e.sh tests/<spec>.spec.ts` | Run against Vite dev, skipping the production build |
| `bash run-e2e.sh --ui` | Playwright UI mode on the same harness; defaults to Vite dev so app edits show |
| `bash packages/e2e/run-e2e.sh --list` | List selected tests without starting services |
| `bun run packages/e2e/run-two-stacks.ts` | Whole suite across two isolated stacks (see below) |

## Projects

`playwright.config.ts` runs each spec once per role project. Every authenticated project ignores `tests/auth/`, so API authorization specs belong in `tests/authorization/`.

`project-selection.ts` keeps a role-only file out of the other role projects. Add a file to a role's list only when every test in it is gated to that role.

## Specs that run last, alone

Some state reaches every spec on the stack: a second active cost centre makes every form ask for a city, a closed FY 2026-27 refuses statement imports dated in it, a policy version in force sends its audience to the accept page, and a hidden CSR-1 registration blocks every CSR utilisation certificate. Such specs go in `exclusiveLastSpecs` (`project-selection.ts`) and run in `exclusive_last`, the teardown of `setup`, which starts once every project depending on `setup` has finished. It has no dependencies, so a failure elsewhere doesn't skip it. Other cost centre specs add their centres inactive and run in parallel; seeding deactivates any `E2E…` centre a stopped run left active.

When filtering an exclusive-last spec with `--grep`, include `authenticate as|<test pattern>` so setup recreates logins for the fresh database. Naming the setup file does not exempt its tests from the filter.

## Global setup and auth

`global-setup.ts` signs in each shared role and Kalakriti actor through the API and saves storage state under `.auth/`. Each actor sends its own `x-forwarded-for` address so it doesn't use up the localhost rate-limit bucket that browser login tests share. Admin-tier fixtures have [two-factor](auth.md#two-factor-authentication) on; sign in as them through `helpers/two-factor.ts`.

API-only authorization tests use `request` rather than `page`, exercising live HTTP and Zero authorization without a browser. Fixture users are inserted by the base seed, bypassing sign-up, email verification and the 18+ declaration, so self-registration is covered only by `tests/auth/register.spec.ts`.

## Seeding and DB isolation

The base seed, `helpers/seed-test-user.ts`, calls the modules in `helpers/seed/` in a fixed order, since later fixtures reference earlier rows. `core.ts` holds what every spec needs and fixtures that several folders read. Every other module is named after the `tests/` folder whose specs read it, so a seed change maps to that folder's specs and its [readers](#selective-e2e-in-ci); put a new fixture in its folder's module. `core.ts` loads `.env.test`, so a module that reads the environment at load time must import from it.

Feature helpers in `helpers/` must be idempotent (`onConflictDoNothing()`) and return inserted IDs.

`run-e2e.sh` starts its own Postgres (`pi-dash-test` on loopback) with ports derived from `WORKTREE_ID`, so runs never touch the dev database. It also builds the signing service from `../KeySeal` (or `KEYSEAL_DIR`) with a throwaway CA from `signing/make-test-pki.sh`, holding a certificate for each seeded trustee and a fake timestamp authority. Specs sign by playing the DSC helper (`helpers/dsc-helper.ts`). A run without the CA fails the signing specs rather than skipping them.

`run-e2e.sh` and the CI e2e job also start two fakes:

- `fake-gowa.ts` stands in for WhatsApp. A send to a phone or group JID containing `gowa-fail` gets a 500, so a spec can fail delivery per recipient. Each group-list request returns a new group, so parallel picker tests never collide. A new WhatsApp endpoint in the client needs a route there; unknown paths return 404.
- `fake-r2.ts` stands in for R2 through `R2_ENDPOINT`, keeping objects in memory without checking signatures; `run-e2e.sh` overrides any R2 values in `.env`. It starts before seeding, which stores the receipt signature there. A new S3 operation needs a handler; others return 501.

## `run-e2e.sh`

- Zero runs in production mode with a test-only `ZERO_ADMIN_PASSWORD`. Inspector-based tests authenticate with that env value, never the interactive prompt or the development-mode bypass.
- The production build is served with `NODE_ENV=test`, which keeps localhost WebSocket behaviour and does not verify deployment CSP. With `VITE_E2E=true` it also raises API rate budgets for shared E2E users.
- `E2E_STACK_INDEX=1|2` gives a run its own ports and container names, so a benchmark on stack 2 can run beside an ordinary stack.

## Single-live-Edition lock

The database allows one live Edition, so distinct fixture IDs do not isolate specs that make an Edition live. Each declares `test.describe.configure({ lock: "single-live-edition" })`, and Playwright never runs two holders at once while everything else stays parallel. A spec that makes an Edition live, or depends on none being live, must take the lock. These specs run once, in `unoriented_volunteer`, the first role project, so their serial work is queued ahead of the rest.

- Add a new live-Edition spec to `singleLiveEditionSpecs` in `project-selection.ts` as well; `project-selection.test.ts` fails when the two disagree.
- Cleanup removes Center scan stages before Centers because their composite foreign key is restrictive.
- Transport fixtures must finalize pickup and venue arrival before testing departure.

## Selective E2E in CI

A pull request runs only the specs its diff can affect; `select-tests.ts` decides each changed file by the rules in `test-areas.ts`, and the step summary lists every changed file with its reason. A file no rule matches walks the reverse import graph to the areas of its importers. Type-only changes are skipped. Anything the planner can't classify or parse runs the full suite, as does a spec leaving `exclusiveLastSpecs` or `singleLiveEditionSpecs`.

Pushes to `master`, dispatches and PRs labelled `run-all-e2e` run everything. Adding the label doesn't start a run (an unrelated label would cancel the real one): add `run-all-e2e`, then "Re-run all jobs".

Areas are the spec folders. A spec joins more areas with a first-line comment, `// @e2e-areas finance income`. Maintaining the map:

- A new spec folder needs an area. A new domain file only a registry imports (mutators, queries, tables) needs an entry, or it runs the full suite.
- A spec reading another folder's seed fixtures adds its folder to that module's `seedReaders` entry.
- `bun run check:e2e-map` checks the map against the files and folders.

A spec that fails because of a change outside its areas is a missed selection: give the file an area or the spec an `@e2e-areas` name. On `master`, the `e2e-shadow` job warns about each failed spec the planner would have skipped. It never fails the run.

## CI sharding

`shard-by-duration.ts` packs selected cases into shards by recorded timings in `.test-durations.json`. Shard 1 runs the selected `exclusive_last` specs.

Each shard builds with `scripts/build-e2e.sh`, which fixes every build input, sets `HERMETIC_ENV=1` so `@pi-dash/env` reads no `.env` file, and runs `build:e2e` through the [remote cache](monorepo.md#remote-cache) only, since a local hit would not re-upload an artifact the server has expired. The pre-push hook runs the same script on a clean tree, so CI usually restores the build instead of making it.

## Two-stack run

`run-two-stacks.ts` runs the whole suite on two independent local stacks; the normal runner stays single-stack.

- The coordinator snapshots tracked and non-ignored working files, so uncommitted changes are included.
- Never link writable `.nitro`, `.vite`, `.vite-temp` or `.cache` between snapshots: a shared Nitro directory mixes asset manifests from concurrent builds and serves missing chunks.
- `partition-specs.ts` keeps every project's cases for a spec file on one stack, preserving serial and `beforeAll` dependencies.

### Books serial group

Matching FY 2026-27's audited figures freezes that year for every spec on the same database. So every test that posts into the books and waits on the result, or matches audited figures, lives in the serial "Books (treasurer)" group of `tests/finance/books.spec.ts`, including voiding a posted reimbursement and payment proof. The Budgets spec posts into FY 2027-28, which nothing freezes, and never changes the main bank account the books fixtures use, so it stays outside. Every test that closes the year lives in `tests/finance/books-year-close.spec.ts`, which runs last, alone. `books-serial-group.test.ts` fails when another spec uses those steps.

## Performance benchmarks

Benchmarks are opt-in specs under `packages/e2e/perf/`, outside the suite's test directory, so CI never runs them; each also skips unless its flag is set. `run-e2e.sh --perf` (first argument) runs them with one worker and no retries. Use an isolated stack:

```bash
env -u ELECTRON_RUN_AS_NODE <FLAG>=true E2E_STACK_INDEX=2 PLAYWRIGHT_HTML_OPEN=never \
  bash packages/e2e/run-e2e.sh --perf perf/<spec>.spec.ts
```

Each spec skips unless its `*_PERFORMANCE` flag is `true`; the skip line names it. The Export first-use benchmark is `tests/authorization/export-ssr.spec.ts` with `EXPORT_SSR_PERFORMANCE`.

### Compare navigation runs

Compare matched production builds with the same seed, role, route sequence, throttling and machine, with no concurrent builds, tests or profilers. Click-to-content includes readiness assertion overhead and is separate from Event Timing latency. Three local samples are not real-user percentiles. Keep the app's preloading and motion settings unchanged, and use equal idle windows (`NAVIGATION_IDLE_WAIT_MS`) when comparing code warming.

Web vitals' interaction measure is a proxy, not field INP; `WEB_VITALS_ASSERT=true` enforces the good thresholds, but production validation still needs real-user measurements. `*_RETURNING=true` measures a reload after a complete visit, preserving HTTP and Zero caches.

### Profiles and query reports

Set `RENDERING_PERFORMANCE_LABEL` to keep matched reports under `tmp/rendering-performance/`. Compare the same Dashboard checkpoint after warm-up; initial route-code and query-cache growth is expected. CPU counters are main-thread time, not utilization. Heap sampling can miss peaks, and process RSS includes native memory and double-counts shared pages when summed. Never use heap-snapshot-inflated RSS as the app's memory requirement.

For the shared filter evaluator alone, run `bun scripts/performance/table-filters.ts before`, make the change, then run it with `after`. Results and limitations live in the [rendering performance audit](../rendering-performance-audit.md).

Keep diagnostic profiling (`NAVIGATION_PROFILE=true`, heap snapshots) separate from latency comparisons. Query benchmark attachments hold counts, timings and sanitized plans, never record contents, filter values or credentials.

### Benchmark rules

- Seeds refuse any database that is not loopback `pi-dash-test`. Use a fresh database when switching `KALAKRITI_GROUP_PERFORMANCE` on or off.
- The `*_INDEX_EXPERIMENT` seed flags add a disposable index in the test database only; leave them off when validating real migrations.
- `--ui` runs on Vite dev, so never compare its timings with production-build runs.
- Keep analyzer time, server hydration (`serverMs`), total hydration (`totalMs`) and navigation time separate; don't subtract them to infer network latency. `navigationAndAnalysisMs` includes the analyzer calls and is not page-load time.
- Inspect every sample's plan, since SQLite plans can change between samples. Some Zero 1.9 analyzer scan counters are negative: keep them in raw diagnostics and ignore them.
- Inspector `rowCount` includes related rows; root counts come from a separate untimed pass.
- Zero caches views by AST, so two query names with the same AST show up as one view.
- Record results, accepted changes and rejected hypotheses in the [query performance audit](../query-performance-audit.md).
