# Authorization

> **Load when**: permissions, roles, `assertHasPermission`, `assertHasPermissionOrTeamLead`, `can`, `hasPermission`, `assertPermission`, route guards, `resolvePermissions`, `rolePermission`, UI permission gates.
> **Related**: `auth.md` (sessions and the `_app` session gate), `data-layer.md`, `caching.md`

## Model

Permissions are defined in `packages/db/src/permissions.ts` and synced to the `permission` table on boot. Roles map to them through `rolePermission`, so never delete or rename an ID without migrating those rows. Split `{entity}.view` (pickers, queries) from `{entity}.manage` (admin pages) when the admin page shows sensitive data.

## Roles

From most to least privileged: `super_admin` (every permission, including reserved ones), the code-managed `admin` and `finance_admin`, custom roles managed in the UI, `volunteer`, and `unoriented_volunteer` (new users and the fallback for a null role). `external_user` is a technical role assigned only by Kalakriti.

Better Auth's admin plugin knows only admin versus user, so custom roles aren't registered with it; `toBetterAuthRole()` maps onto it and the real role stays in `user.role`.

Reserved permissions belong to `super_admin` alone: they are hidden from role management, rejected by custom-role mutations and stripped from every other role on sync. Two permissions are narrower than their neighbours because of what they expose. `notifications.view_delivery` shows people's message text, so `finance_admin` and `jobs.manage` don't include it. `privacy.requests` opens people's privacy requests and only `super_admin` holds it by default ([data rights](auth.md#data-rights)).

## Resolution

`resolvePermissions()` caches a role's permissions per process ([caching](caching.md)). A role that requires two-factor authorizes as no permissions until the holder enrols ([two-factor](auth.md#two-factor-authentication)).

## Enforcement

| Layer | Check |
|---|---|
| Zero mutators (server pass) | `assertHasPermission(ctx, "id")`; `assertIsLoggedIn(ctx)` for any signed-in user |
| Team-scoped mutators | `assertHasPermissionOrTeamLead()` lets team leads act on their team without the global permission |
| Zero queries and conditional server checks | `can(ctx, "id")` |
| Route guards | `assertPermission(context, "id")` in `beforeLoad` |
| Server functions and API routes | `assertServerPermission(session, "id")` |
| UI | `hasPermission("id")` controls visibility |

Server functions and API routes throw expected failures as `HttpError`, which Start answers with its status and Error Tracking skips ([observability](observability.md#posthog)). Zero mutators throw plain errors, which Zero returns as mutation results.

Client-side mutator runs are optimistic; the server pass is authoritative. Gate a protected route in `beforeLoad` and its UI action with `hasPermission`.

Cookie-authenticated raw API writes call `requireSession` before side effects; it adds origin, Fetch Metadata and referrer checks against `CORS_ORIGIN`. Headerless server calls still need a valid session, which lets zero-cache call back. Better Auth and Start server functions keep their own CSRF checks, and signed webhooks and bearer APIs have their own authentication.

Programme leads act without a permission on reimbursements and vendor payments charged to their programme ([approval policy](finance-and-programmes.md#approval-policy)), checked in the mutators and queries.

A user's email and phone need `users.view`, except for a team's or event's own people: those who manage its members see their contacts ([teams](teams-and-events.md#teams), [event members](teams-and-events.md#members-and-self-join)), and interest reviewers see pending requesters' ([interest](teams-and-events.md#interest)). External users' contacts are never shown. Picker access is not contact access: pickers return blank emails to callers without `users.view`.
