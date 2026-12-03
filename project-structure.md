# Project structure

The repository map. Commands and the doc routing table are in the agent guide (`.ruler/agent-guide.md`); subsystem detail is in [docs/architecture/](docs/architecture/index.md).

`apps/web/` is the full-stack TanStack Start app. Server functions live in `src/functions/`, routes in `src/routes/`, and Nitro plugins and middleware in `server/`.

`docs/listings/` holds what the ChatGPT and Claude directory listings are made from ([assistants](docs/architecture/assistants.md#directory-listings)).

`services/` holds what isn't a Bun workspace and runs on its own: `signing-plugin`, the plugin for the KeySeal signing service that checks and signs governance PDFs ([governance](docs/architecture/governance.md#signing-service)).

## Packages

| Package | Purpose |
|---|---|
| `auth` | Better Auth config, admin seeding and sign-up links |
| `config` | Shared TypeScript and tooling config |
| `db` | Drizzle schema (`src/schema/private/` for server-only data), migrations, the permission registry, the ledger posting engine and data scripts |
| `design-system` | shadcn and reui components and the design tokens |
| `e2e` | Playwright specs, page objects, fixtures and seeds |
| `editor` | Plate editor and renderer |
| `email` | Resend mailer, bounce webhook and React Email templates |
| `env` | Server and web environment contracts |
| `jobs` | pg-boss worker, handlers and schedules. Mutators import only `@pi-dash/jobs/enqueue` |
| `notifications` | One sender per domain, batching, digests, topics and preferences |
| `observability` | Logging wrappers for tasks and fire-and-forget work |
| `pdf` | Cash vouchers, donation receipts, Kalakriti ID cards |
| `shared` | Client-safe constants, types and rules |
| `whatsapp` | GoWA gateway and WhatsApp Cloud API clients |
| `zero` | Zero queries, mutators and the generated schema |

## Key patterns

### Adding a new table

Copy an existing table such as `components/reimbursements/` and follow the `create-data-table` skill. Keep the route file a thin shell that runs Zero queries and passes data and callbacks to the table.

### Imports

- Design-system components: `@pi-dash/design-system/components/ui/...` or `/reui/...`, never `src/` paths.
- Constants the client needs go in `@pi-dash/shared`, imported by file path.
- Server functions, API routes and server-only packages use static imports; TanStack Start already keeps them out of the client bundle. Dynamic `import()` belongs in Zero mutators ([data layer](docs/architecture/data-layer.md#mutators)) and in `React.lazy` for heavy UI.
- The React Compiler is on, so new code needs no hand-written `useMemo` or `useCallback`. Keep existing ones where a third-party component or shared hook needs a stable reference.

### Structured logging

Server code logs with evlog wide events, never `console.error`.

```ts
const log = createRequestLogger();
log.set({ mutator: "createTeam", teamId });
try {
  // work
} catch (error) {
  log.error(error instanceof Error ? error : String(error), { step: "notify" });
  throw error;
} finally {
  log.emit();
}
```

Client code logs with `log.error({ component, action, error })` (`src/lib/client-logger.ts`), and Zero mutation results go through `handleMutationResult()`. Detail: [observability](docs/architecture/observability.md) and the `add-logging` skill.

### Unit tests

`bun run test:unit` runs every workspace's `test:unit` script; the web one (`apps/web/test-unit.sh`) covers only `src/lib`, `components`, `routes`, `functions` and `hooks`. Tests sit next to the code as `foo.test.ts`.

`*.db.test.ts` files run against a local, migrated and seeded database, each test in a rolled-back transaction. Each names its opt-in `*_TEST_DATABASE_URL` at the top and skips unless it points at localhost (the web give.do payout test also needs it to equal `DATABASE_URL`), so CI skips them all. A worktree with `--isolated-db` is the safe target.

Never put tests in `packages/db/src/schema/`: `drizzle-kit push` loads every file there, and CI's E2E schema push fails. `scripts/*.test.ts` belong to no workspace, so run them with `bun test scripts/`.

## Legacy data import

`packages/db/scripts/migrate-legacy-data.ts` imports the old Laravel/MySQL platform's `proudindian.sql` (not committed). It purges existing data first, so run it only against the `postgres-migration` service:

```bash
docker compose --env-file .env -f packages/db/docker-compose.yml up -d postgres-migration
cd packages/db && DATABASE_URL="postgres://postgres:db@1234@localhost:5434/pi-dash-migration" bun x drizzle-kit push
DATABASE_URL="postgres://postgres:db@1234@localhost:5434/pi-dash-migration" ADMIN_EMAIL="..." \
  bun run packages/db/scripts/migrate-legacy-data.ts
```

`ADMIN_EMAIL` keeps that user during the purge. Set `OLD_R2_*` and `NEW_R2_*` to copy files; without them, file rows keep the old keys.

## Library docs (Context7)

| Library | Context7 ID |
|---|---|
| React | `/websites/react_dev` |
| TanStack Start | `/websites/tanstack_start_framework_react` |
| TanStack Router | `/tanstack/router` |
| TanStack Form | `/tanstack/form` |
| TanStack Table | `/websites/tanstack_table` |
| Rocicorp Zero | `/llmstxt/zero_rocicorp_dev_llms_txt` |
| Drizzle ORM | `/drizzle-team/drizzle-orm-docs` |
| drizzle-zero | `/briefhq/drizzle-zero` |
| Better Auth | `/better-auth/better-auth` |
| Zod | `/colinhacks/zod` |
| Tailwind CSS v4 | `/websites/tailwindcss` |
| shadcn/ui | `/shadcn/ui` |
| Vitest | `/vitest-dev/vitest` |
| Playwright | `/microsoft/playwright` |
| Cloudflare R2 | `/llmstxt/developers_cloudflare_r2_llms-full_txt` |
| evlog | `/hugorcd/evlog` |
| Turborepo | `/vercel/turborepo` |
| React Email | `/resend/react-email` |
| Resend | `/resend/resend-node` |
| nuqs | `/47ng/nuqs` |
| dnd-kit | `/clauderic/dnd-kit` |
| t3-env | `/t3-oss/t3-env` |
