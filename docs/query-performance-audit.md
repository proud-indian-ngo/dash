# Query performance audit

What the query and browser performance work established for future changes: the rules it supports, the decisions now in code and why, the approaches that were rejected, and the work still open. Benchmark commands, fixtures and flags are in [E2E testing](architecture/e2e-testing.md#performance-benchmarks); implementation rules are in `.agents/skills/query-performance/SKILL.md`. Record new comparisons and rejected hypotheses here.

Numbers come from the synthetic local fixtures (optimized build). "Analyzer" means the median of three Zero analyzer samples. Local results show query work, not production latency.

## Rules

- Global admins skip most permission predicates. Measure the restricted role too: Edition admin roughly doubles the reads of global admin on Students, Entries and Food.
- A lower scan count is less work, not a faster page. Several indexes cut scans by 80–97% with no timing change; accept them only when growth or plan stability justifies the write cost.
- Root scans on unbounded admin lists are expected. Small lookup tables (categories, groups, preferences, banking) cost 10–15 ms and need no index.
- Check the plan of every sample. SQLite chose a 4.5-million-row scan once and the index on later samples.
- When narrowing a projection, compare fresh and warm navigation as well as analyzer time (see the rejected `teamEvent.byId` change below).
- An index must match the query's sort exactly: `audit_log_attempted_at_id_idx` needs `DESC NULLS FIRST`, and Drizzle's default `NULLS LAST` left the sort in place.
- Migrations that drop or build indexes run in the Drizzle runner's single transaction and hold table locks until commit, so deploy them in a quiet window. `DROP INDEX CONCURRENTLY` does not work with that runner.
- Warm route code when the page is idle, with bounded budgets; don't warm every database query. Longer idle windows let finance destinations need no post-click JavaScript. Scheduling rules live in [route preloads](architecture/data-layer.md#route-preloads).

## Decisions in code

These preserve results, permissions and cache behaviour; undoing one needs a new measurement.

- `eventInterest.byCurrentUser` skips the Event-existence predicate for `events.view_all`: the non-null foreign key guarantees the Event.
- Event detail mounts `eventFeedback.byEvent` only for feedback managers, and the Team route has no unconditional `teamEvent.byTeam` preload, so a denied Team syncs nothing.
- Kalakriti Food memberships expand an admitted link's Center directly rather than re-checking `foodCenter`; live revocation still removes rows from an open page.
- Entry eligibility builds an Entry-by-Student map once per calculation.
- Audit Log facets use one `GROUPING SETS` query.
- Server tables reset pagination when the debounced search commits, so a search from page two makes one request.
- The request logger is created before the handler; created after, it logged wrong durations.
- Claim hover starts the download 500 ms ahead; an immediate pointerdown cancels the hover timer so navigation doesn't preload twice.
- Users reuse the session's private list and role options while refreshing. Table mounting then moves into the first interaction, which is expected.
- Pages reserve their loading geometry: Food, Deed (rules and history layout), Documents (resolves signing-service status before rendering its warning, so its loader blocks on first entry) and Declarations (waits for personal and board data). A separate signing-status cache showed no navigation benefit.
- The trustee register preloads deed versions with trustees, since both gate its loading state, and defers the trustee form with its private requests. The shared form library stays eager.

## Rejected approaches

| Approach | Why rejected |
|---|---|
| Audit facets via sorted `array_agg(DISTINCT …)` | Sorted every row; about 70 ms vs 14 ms for `GROUPING SETS` |
| Audit deep pages via an ID-only subquery | Sort still spilled; no consistent HTTP gain. The ordered index fixed it instead |
| Audit search with `count(*) over()` | Broad search 35 → 58 ms and past-end offset 143 → 282 ms |
| Scheduled Messages ordering indexes | Removed temp sorts but no timing change (134 → 132 ms) |
| Entry member `(entry_id, edition_id, id)` index | Fewer scans for individual and ten-member group Entries, no timing gain; flag kept as an experiment |
| Factor category-lead and coordinator checks under one Division → Competition traversal | Saved 60 reads (under 0.5%), no timing gain |
| Drop the nested interest expansion from `teamEvent.byId` | Query reads 1,609 → 7, but time to a usable 801-interest queue got worse (cold 940 → 1,328 ms, warm 673 → 793 ms) |
| Another permission shortcut or speculative index for admin Entries | The admin shortcut already exists and the analyzer shows no alternative join plan; the cost is the relationship graph |
| Splitting the claim editor | Saved about 35 KB, but mobile first edit rose from 511 to 900 ms with readiness unchanged |
| Caching table width | Mobile repeat Users improved slightly, desktop and first visits slowed |
| Deferring the governance period forms | Saved 27 KB but slowed mobile Add trustee from 363 to 947 ms |
| Memoizing the contribution form or changing the mobile drawer | Base UI drawer geometry reads dominate first open (about 245 ms); form code is about 20 ms. Reduced motion doesn't help, since the cost is mounting |

## Production observations

- Production audit SELECTs averaged 0.1–2.8 ms while HTTP took about 370–385 ms on every route, including `/api/health`, almost all waiting for the first byte. PostgreSQL is not the main HTTP cost; the network, proxy or origin is, but the split is not isolated.
- The read-only `pgbot` snapshot showed no replication lag, no blocked sessions and a 100% cache hit rate in a short sample. Zero's CVR `rows` table was 65 of 105 MiB. Its unindexed-foreign-key and overlapping-index findings are candidates, not a migration list.
- `pg_stat_statements` does not measure Zero's SQLite hydration.

## Remaining work

- Profile the query groups never measured: finance, ledger, parties, social, inventory (`accountHead`, `contribution`, `contributionReceipt`, `costCentre`, `fiscalYear`, `fund`, `gatewaySettlement`, `importBatch`, `kalakritiInventory`, `ledger`, `orgAccount`, `otherIncome`, `party`, `programme`, `project`, `socialPost`, `socialRun`, `statementLine`), with populated fixtures.
- Entries is the largest Zero workload: about 1.2 s and 36,000 reads for 3,000 Entries as admin, 1.7–1.8 s for Edition admin and overall-events lead. Investigate its permission and relationship graph; further indexes have not helped.
- Edition-admin Food Students (about 1.1 s), Food memberships (about 640 ms) and Students directory (about 650 ms) remain expensive.
- Jobs list, count and queue stats: need a populated workload and plans. Analytics chart rendering is unprofiled.
- Kalakriti Audit deep offsets and counts still scan and sort.
- Audit Log substring search (about 150 ms HTTP on 50,000 rows) needs its own approach that keeps case-insensitive matching across all five fields.
- Unmeasured scopes: restricted Judge visibility, Team member and lead scopes beyond the one queue, denied preference lookups, the coordinator's denied Guardian-assignment query, attachment-heavy requests, recurring Event exceptions, long per-request histories, many Teams, many Editions, large category catalogues.
- Live Kalakriti mutations, camera scanning and finalized scan-stage history.
- 11 overlapping production indexes with recorded use still need workload comparisons.
- Production: correlate a real navigation window with `pg_stat_statements` and `track_io_timing`, and measure Zero replica storage and CPU.
