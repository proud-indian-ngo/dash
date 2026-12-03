# Rendering performance audit

What a rendering audit established that future changes need: the rules for the shared table filter evaluator, the investigation thresholds, the changes that were rejected and why, and what is still worth measuring. Commands and flags live in [E2E testing](architecture/e2e-testing.md#profiles-and-query-reports); raw reports stay under the ignored `tmp/rendering-performance/` directory.

## Filter evaluator rules

The shared table filter evaluator prepares its query tree, membership operands and date bounds once per query, not per row. That cut evaluation time by about 79% and temporary allocation by about 95% on the audit workload (5,000 rows, a nested status, tags, amount and relative-date filter, 20 passes).

- Compilation preserves short-circuiting and the permissive fallbacks for incomplete filters.
- Malformed date operands must stay safe even on unreachable branches, because compilation visits the whole tree.
- `has_all_of` keeps a per-row set, to avoid quadratic work on large arrays.

## Thresholds

On the audit fixture (1,000 users, 600 events, 1,000 reimbursements, 500 advances, 1,000 vendor payments) and profile (Chromium, 1366×768, 4× CPU slowdown on an M1 Pro), investigate filter evaluation above 100 ms per 20-pass sample or a sampled JS heap above 100 MiB. These are investigation thresholds with headroom, not portable CI timing assertions.

For capacity planning, the workload held about 46 MiB of retained JS and up to 268 MiB of renderer RSS, around 506 MiB for a dedicated browser session. Allow headroom for longer sessions and media-heavy routes. These are not minimum RAM requirements; retest on a target device before setting a hardware floor.

Post-GC heap growth over repeated navigation was engine code and browser instrumentation, with no app-specific constructor dominating. That is not a proof that the app is leak-free.

## Rejected changes

- **Extra table memoization:** the React Compiler output already caches filtered data, view counts, options and icons.
- **Table virtualization:** row DOM is already bounded by pagination.
- **Photo object-URL cleanup:** the event gallery uses HTTP media URLs, and other blob preview and download paths already revoke theirs.

Width-cache and reduced-motion experiments are in the [query performance audit](query-performance-audit.md#rejected-approaches).

## Still to measure

- Dashboard and Reimbursements main-thread work, the highest-priority route-level targets.
- Zero view construction and Base UI scroll and layout work, both material in profiles.
- Photo-gallery scaling, hidden-tab polling and large Kalakriti catalogues, each with a workload of its own.

The audit doesn't cover field INP, production percentiles, all role combinations, image-decoding budgets or overnight leak behaviour.
