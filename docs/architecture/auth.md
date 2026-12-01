# Authentication

> **Load when**: Better Auth, sessions, sign-in, two-factor authentication, volunteer sign-up, `/register` links, email verification redirects, `getAuth`, `requireSession`, the `_app` session gate, Zero auth, impersonation, user admin (`/users`), Settings > Roles, orientation.
> **Related**: `authorization.md` (permissions and route guards), `data-layer.md`, `caching.md`

## Setup

Better Auth is configured in `packages/auth/src/auth.ts`.

- Password accounts use provider `credential`.
- Custom roles are not registered with the admin plugin (`authorization.md`).
- Email verification is required. Opening the verification link signs the account in (`autoSignInAfterVerification`) and lands on its event, or `/`.
- Public volunteer sign-up is at `/register`. Assistants sign people up without a password ([assistants](assistants.md#sign-up-by-an-assistant)); verifying sends those accounts to `/set-password` first.
- Better Auth is also the OAuth 2.1 server assistants connect accounts through (`@better-auth/mcp` with `jwt()`); see [connected accounts](assistants.md#connected-accounts).

### Bot checks

Better Auth's `captcha` plugin requires a Cloudflare Turnstile token on sign-in, sign-up and password-reset requests, including the vote re-auth dialog. The two-factor verify endpoints don't take one: they only work with the short-lived cookie a captcha-checked sign-in sets, and the plugin caps attempts per challenge and locks the account after repeated failures. Each endpoint has its own action (`packages/shared/src/turnstile.ts`), and siteverify must report the `CORS_ORIGIN` hostname, so a token minted for another form or site is rejected. Direct `auth.api` calls skip the check because they bypass the HTTP handler.

`useTurnstile` renders the widget and hands each token to one request, then resets it: tokens are single-use. With `TURNSTILE_SECRET_KEY` unset the server skips the check, and with `VITE_TURNSTILE_SITE_KEY` unset no widget renders; local dev, CI and E2E run without either. The production widget is registered for `dash.proudindian.ngo` only, so test the real widget locally with Cloudflare's [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) rather than the production site key.

Turnstile needs `https://challenges.cloudflare.com` in both CSP `script-src` and `frame-src`. Verify CSP changes with production headers: the ordinary E2E server uses `NODE_ENV=test`, so it cannot catch a policy that blocks the widget.

## Session flow

1. A volunteer signs up (or an admin creates the account), verifies email and signs in.
2. The `_app` layout's `beforeLoad` calls `getCachedAuth()`, which returns session and permissions together and caches them on the client (`caching.md`). With no session it redirects to `/login` with the full current location. If the permissions can't be read it throws to the error screen, whose retry asks again; it never treats the user as having none. `_app` has an infinite `staleTime`, so `beforeLoad` reruns only when invalidated.
3. Server functions and API routes call `requireSession(request)` (`apps/web/src/lib/api-auth.ts`).
4. zero-cache forwards cookies to `/api/zero/mutate` and `/api/zero/query`. The app validates the session cookie and builds the Zero context. There is no separate JWT.

Email recovery and administrative password resets revoke all of the target user's sessions. A successful reset requires signing in again with the new password.

Focusing the login form warms the intended destination’s matched route chunks, including its layout, through the router’s code-only loader. It runs no route guards, data loaders or Zero instance before sign-in. Authentication and permissions are still resolved by `_app` when navigation begins.

## Two-factor authentication

Better Auth's `twoFactor` plugin: authenticator-app codes (TOTP, issuer "Proud Indian") and ten backup codes. Secrets and backup codes are encrypted with `BETTER_AUTH_SECRET` in `private.two_factor`, which never syncs; Zero sees only the user's public fields, not `user.two_factor_enabled`. Replacing that secret outright makes every enrolment unreadable and sends everyone back to enrol; keep the old one readable through Better Auth's versioned secrets instead.

- **Roles that require it.** Each role has a "Require two-factor authentication" switch in Settings > Roles (`role.requires_two_factor`), which only a `super_admin` can change (`settings.role_two_factor`, reserved; audited as `role.two_factor.update`). New databases start with `super_admin`, `admin` and `finance_admin` on, and `super_admin` is always on, in code and on every sync, so a stolen password can't switch the requirement off for everyone. `roleRequiresTwoFactor` caches the set for 60 seconds per process, like permissions.
- **Holders enrol first.** Someone whose role requires it and who hasn't turned it on gets `two_factor_pending` in place of their role from `withTwoFactorGate` (`packages/auth/src/two-factor-gate.ts`), which `requireSession`, `authMiddleware` and the assistant account tools apply. No role grants that one anything, so every server check, Zero included, refuses until enrolment finishes, existing sessions too. Better Auth's own endpoints still see the stored role. `getAuth` reports `twoFactorPending`, and `_app` sends the person to `/two-factor-setup` with the page they wanted. A `before` hook refuses `/two-factor/disable` for a role that requires it.
- **Everyone else** turns it on or off in Settings > Account.
- **Sign-in.** A password that needs a second step answers `twoFactorRedirect` and sets no session. The login form then asks for a code on the same page, so the `redirect` and an assistant's signed OAuth query ride along with the verify request and the connect flow continues to consent. "Trust this device" skips the step on that browser for 30 days. The vote re-auth dialog asks for the code too. Sign-in side effects (reactivating the account, recording the sign-in for the inactivity rule) run in the `sign-in-follow-up` plugin after `twoFactor()`, so a password alone triggers neither. A verification link never signs in an account with two-factor on; it sends the person to log in.
- **Lost phone.** A `super_admin` (`users.reset_two_factor`, reserved) resets it from `/users`: the secret, backup codes and trusted devices go and the person is signed out everywhere. An admin is sent to enrolment at the next log in.
- **Audit.** Setup, the enabling code, new backup codes and turning it off are audited through `/api/auth` (`apps/web/src/lib/audit-auth.ts`); the reset is `user.two_factor.reset`. The sign-in step has no session yet, so it stays outside the ledger.

## Volunteer sign-up

### Age, notice and consent

Self-registration is 18+, and the dashboard doesn't collect dates of birth or gender (India's DPDP Act: collect only what's needed).

The DPDP Act also wants a notice before collection and consent we can prove (s.5, s.6(10)). Unlike GDPR it has no contract or legitimate-interest ground, so even the account rests on consent. The form shows a two-line summary with the itemised notice one tap away (`ConsentNotice`; Rule 3 wants it presented with the form, and the privacy policy on the website is the long form). "Agree and create account", beside a statement of what it agrees to, is the clear affirmative action: it sends `isAdult: true` and `consents` with the account consent and the WhatsApp groups switch, off until switched on. A Better Auth `before` hook in `packages/auth/src/auth.ts` refuses `/sign-up/email` without either. Analytics and photos are asked where they come up, not at sign-up: `ConsentQuestion` asks about analytics in a strip on every dashboard page, and about photos on the page of an event the person has joined, each until answered. The `after` hook appends the answers, with the 18+ declaration, to `private.consent_record`: one row per answer, never updated, each naming the notice version (`CONSENT_NOTICE_VERSION` in `@pi-dash/shared/consent`). A person's current answer is their latest row; a purpose with no row was never asked and counts as no. `PURPOSE_NOTICE_VERSIONS` records the version in which each purpose's wording last changed, and an answer given to older wording drops out of `loadConsentState`, so only that question is asked again.

Anyone whose latest account consent is missing or predates the account wording (people who signed up before the notice, admin and assistant sign-ups, and everyone after the account text changes) is sent by `_app`'s guard to `/privacy-consent`, which asks for a yes or no on WhatsApp groups, with neither chosen, and "Agree and continue". Kalakriti's external accounts are exempt. Settings > Privacy gives or withdraws each optional consent with one switch, as easily as it was given (s.6(4)). Change the notice text only together with a new `CONSENT_NOTICE_VERSION`, and move the changed purposes' entries to it.

### Link parameters

Each is optional and independent. Invalid values are dropped and the page still loads.

| Param | Effect |
|---|---|
| `?group=` | Stored on `user.registrationGroup`. Never touches events |
| `?eventId=<uuid>&sig=` | A signed sign-up link. Enrols the new user on the event after sign-up, if it is open and has not started |
| `?interestEventId=<uuid>[&occDate=]` | Website sign-up links. Files event interest after verification |

`?eventId=` enrolment:

- Needs `sig`, an HMAC-SHA256 of the event ID under `EVENT_SIGNUP_LINK_SECRET` (`packages/auth/src/event-signup-link.ts`). Event IDs are public (the events feed, the Kalakriti schedule), so a bare ID enrols no one. Without the secret, links are off.
- Whoever adds the event's members gets the link: "Sign-up link" on the event page, or on the Kalakriti Volunteers page for a linked event. Handing one out is audited.
- A link works for anyone until the event starts and cannot be revoked on its own; rotating the secret ends every link.
- Writes `team_event_member` directly; no team membership needed.
- For a Kalakriti-linked event it also adds a volunteer Edition membership and promotes only `unoriented_volunteer` to `volunteer`. Guardian and external identities are excluded.
- Promotion revokes sessions in the same transaction, then invalidates role caches and enqueues jobs after commit.
- Enrolment runs fire-and-forget after the user row is confirmed and never fails sign-up.

`?interestEventId=`:

- Nothing is written at sign-up. The redirect travels through the verification email.
- `/verify-email` verifies on its **Confirm email** button, never on load: verifying signs the account in, and mail scanners open links. Better Auth's own `GET /api/auth/verify-email` is in `disabledPaths`, or a link to it could sign a visitor into someone else's account. It files a pending `event_interest` (`packages/auth/src/register-interest.ts`) on the account's first verification only, then notifies team leads and opens the event signed in. A series occurrence is materialised (`recurring-events.md`).
- Private, Kalakriti, cancelled or started sessions are skipped. It never enrols; a team lead approves as usual.

### Event redirects

- `@pi-dash/shared/event-redirect` is the single validator for sign-up redirects.
- On an unverified sign-in Better Auth re-sends verification. The login form sends the redirect in the `x-auth-event-redirect` header, because a `callbackURL` would make the client redirect plugin reload the page.

### Audit

Unauthenticated sign-up stays outside the audit ledger. Never put group text in `audit_log`.

## Impersonation

- The admin plugin stores the impersonator in `session.impersonated_by`. There is no UI entry point.
- The impersonator gets exactly the target's permissions.
- Audit entries snapshot the actor and impersonator, so deleting a user does not erase attribution.
- Before adding a UI, decide which actions to block while impersonating (such as changing the target's password) and how the session ends. Keep resulting commands inside the audit boundaries.

## Users and access

### User admin

`/users` and its private server-read list need `users.manage`. The list refreshes after mutations, on focus, and while visible because private fields no longer receive Zero updates. `users.view` widens the public directory and permits contact hover details; people can also read their own details. Each user-admin write checks its own permission and is audited.

Private picker reads use their operation's permission: `messages.schedule` for WhatsApp recipients, `finance.manage` for programme leads, and the existing edition-scoped roster authority for Kalakriti registration groups. Roster metadata refreshes as membership changes, on focus and every 30 seconds while visible; background failures leave the loaded roster usable with a retry notice. Avatar fallbacks resolve the email on the server and render a DiceBear Cameo avatar in-process for authenticated callers, so no third party sees the email or its hash (the dashboard no longer looks up Gravatar). `UserAvatar` also falls back to this route when an uploaded photo fails to load. None of these fields enter the shared Zero user projection ([data layer](data-layer.md#schema)).

- A role change revokes the user's sessions and invalidates both roles' permission caches.
- Users with the technical `external_user` role are refused by every action, and no action can assign that role.
- Delete is refused while `userHasExpensesInBooks` finds a standing posting for an expense the user raised or recorded. Those rows cascade with the user, and the next posting run would reverse money that really left the bank, so ban the account instead.
- Delete is also refused while other records still reference the user (events, photos and updates they created, among others). It is tried first in a rolled-back transaction, because better-auth's `removeUser` drops sessions and logins before the user row. WhatsApp group removal is queued only after the delete succeeds.
- `users.edit` holders can clear email suppression with **Resume email** ([bounces and complaints](notifications.md#bounces-and-complaints)).

### Roles

Settings > Roles needs `settings.roles`. Admin-tier and technical roles can't be edited. System roles can't be deleted, nor can a role that still has users. Reserved permissions can't be assigned. Checks and the role order are in [authorization](authorization.md).

### Orientation

New sign-ups get `unoriented_volunteer`, seeded with `UNORIENTED_VOLUNTEER_PERMISSIONS`. They join the orientation WhatsApp group, and the team member picker leaves them out.

An admin with `users.edit` orients a volunteer by changing their role to `volunteer`. The orientation job then moves them from the orientation group to the all-volunteers group. Kalakriti enrolment, or a Kalakriti responsibility, also promotes `unoriented_volunteer` to `volunteer` ([volunteer roster and orientation](kalakriti-registration.md#volunteer-roster-and-orientation)), and so does being marked present at an event ([attendance](teams-and-events.md#attendance)). Both run the same transaction (role change plus session revocation) and post-commit effects. Nothing demotes automatically.

## Data rights

The DPDP Act lets people see, correct and erase their data, name a nominee and complain (s.11 to 14). Rule 14(3) caps our answer at 90 days, which the privacy policy publishes; we aim for 30, and the log shows each open request's due date against that target.

`/data-requests` is the log, in `private.data_rights_request`. Its permission, `privacy.requests`, is withheld from `admin` and `finance_admin`, so only `super_admin` holds it by default. Requests that arrive by email are logged by hand and closed as done or refused with what we did; a refusal has to give the reason and point to the Data Protection Board. Each entry copies the requester's name and contact rather than relying on their account, so it still says who asked after that account is gone. Keep what the details field holds to what the request needs.

Self-service requests log themselves as done, so the log shows every request, not only the emailed ones. **Download my data** in Settings > Privacy answers the access right: one JSON file of what the person gave or made (profile, consents, teams, events and attendance, posts, photos, claims and payments they filed, bank accounts with the number and UPI ID masked, sessions), plus `DATA_RECIPIENTS`, the processors who handle it, which must match the privacy policy. It leaves out secrets, what staff recorded about them, such as who reviewed a claim, and other people's data. It is a `POST`, audited like the other exports that carry personal data.

A person names one **nominee** in Settings > Privacy (s.14, Rule 14(4)): a name, a contact and the relationship, in `private.nominee`. Nothing acts on it automatically. When a nominee writes in, log it as a request from them and ask for a death certificate or medical evidence before answering. Naming, changing or removing a nominee logs itself; the nominee is in the person's download and goes when they delete their account.

**Delete my account** answers the erasure right by scrubbing, not deleting, because claims, payments and attendance cascade or point at the user row and finance and outcome records must survive. After the person's password (accounts without one set it first), and only for non-admin roles with no trustee record and no claim or payment in progress, `eraseOwnAccount` in one transaction: logs the request with their real name and email, withdraws every consent, deletes sessions, logins, bank accounts, the nominee, notifications, team places, upcoming events, pending interest and RSVP votes, blanks Kalakriti membership snapshots, and replaces the name, email and phone with "Deleted volunteer" and a placeholder address on a banned row. Past attendance and their claims stay attached to that anonymous row. WhatsApp group removal, the avatar's R2 object and a confirmation email to the old address follow, best-effort. So does deleting their PostHog person and events, by user ID: a `posthog-delete-person` job that retries for hours, so a PostHog outage doesn't leave analytics behind ([PostHog](observability.md#posthog)). Their audit entries lose their name after 13 months like any other; the log entry is the one place the person stays named, kept at least a year under Rule 8(3) and deleted 3 years after the request closes ([retention](#retention)).

### Retention

The trust's retention schedule (DPDP s.8(7)) is in `@pi-dash/shared/retention`. Rule 8(3) wants processing logs kept at least a year, so logs keep 13 months. The nightly `apply-retention` job deletes sessions (IP and browser) and WhatsApp RSVP votes after that, removes actors' names from older audit entries outside money and governance ([audit ledger](audit-log.md#row-lifecycle)), and deletes data requests 3 years after they close, while open ones stay. Email and WhatsApp send logs, GoWA messages, held notifications and read notifications already prune themselves sooner. Money records (10 years under Rule 17AA) and Kalakriti data are not pruned yet.

The weekly `review-inactive-accounts` job applies the trust's own inactivity rule (not a legal duty): a volunteer with no sign-in for three years gets a warning email, and 30 days after it is sent is erased the same way as Delete my account (`eraseAccountAndFollowUp` in `@pi-dash/jobs/erase-account`), without a data-request entry or consent withdrawal, since they asked for nothing. Admin tiers, technical roles and banned accounts are skipped, and anyone with a claim or payment in progress or on the trustee register is warned but kept. Sign-ins are recorded in `private.account_activity` by Better Auth's session hook, impersonation excepted, because sessions are pruned after 13 months; before a recorded sign-in, the newest session or the account's creation counts. The table was seeded from sessions when it was added, and accounts with none left started at that date, so pruned evidence never makes someone look inactive. A warning that fails to send is retried the next week, and an address on the suppression list is never warned, so the job never erases that account. Signing in after a warning keeps the account, and a later spell of inactivity warns again.

