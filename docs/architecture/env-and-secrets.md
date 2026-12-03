# Environment and secrets

> **Load when**: `packages/env`, `.env`, `.env.worktree`, worktree port collisions, env validation, `VITE_*` variables.
> **Related**: `monorepo.md`, `data-layer.md`, `auth.md`

The full variable list is in [DEPLOYMENT.md](../../DEPLOYMENT.md#environment-variables). Loading and worktree port detection are in `packages/env/src/index.ts`; production has no `.env` files.

## Loading gotchas

- `.env.worktree` overrides `.env`, and a variable set explicitly in the environment wins over both, even when empty. That is how `DATABASE_URL=... bun run <script>` and `run-e2e.sh` blanking secrets work. Because Bun pre-loads `.env` files, a `process.env` value identical to the file's counts as loaded from the file.
- Under E2E (`VITE_E2E`) `.env.worktree` is skipped, since `run-e2e.sh` already exported ports.
- Auto-detected worktree ports have only nine IDs, so two auto-detected worktrees collide about 11% of the time. Use `bun run worktree:setup <ID>` for reliable isolation.
- Both validators treat empty strings as unset.

## Server and web contracts

`@pi-dash/env/server` holds every server variable, including secrets; importing it from client code leaks them into the bundle. `@pi-dash/env/web` holds `VITE_*` variables only and is safe for the client.

## Secret handling

- `DATA_ENCRYPTION_KEY` encrypts finance-private fields and keys contribution-import and bank-statement hashes. Outside production the hashes fall back to a key derived from `BETTER_AUTH_SECRET`. Changing the key, or moving from the fallback to a real key, silently changes the hashes: re-uploads without an external ID stop matching, and rows with one show as changed. The `h1:` prefix names the scheme, not the key, so there is no rotation path ("Import hashes and the key" in `finance-income.md`).
- The key also signs receipt verification links printed as QR codes, so changing it breaks every printed receipt. Outside production those links use the fallback and never verify against production.
- Scripts that write encrypted values must run with the production key.
