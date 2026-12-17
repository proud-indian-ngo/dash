# Authentication

> **Load when**: Better Auth, sessions, sign-in, two-factor authentication, volunteer sign-up, `/register` links, email verification redirects, `getAuth`, `requireSession`, the `_app` session gate, Zero auth, impersonation, user admin (`/users`), Settings > Roles, orientation.
> **Related**: `authorization.md` (permissions and route guards), `data-layer.md`, `caching.md`

## Setup

Better Auth is configured in `packages/auth/src/auth.ts`. It is also the OAuth 2.1 server assistants connect accounts through ([connected accounts](assistants.md#connected-accounts)). Assistants sign people up without a password ([assistants](assistants.md#sign-up-by-an-assistant)), so verifying sends those accounts to `/set-password` first.

### Bot checks

Better Auth's `captcha` plugin requires a Cloudflare Turnstile token on sign-in, sign-up and password reset, including the vote re-auth dialog. The two-factor verify endpoints don't take one: they work only with the short-lived cookie a captcha-checked sign-in sets, and the plugin caps attempts and locks the account after repeated failures. Each endpoint has its own action, and siteverify must report the `CORS_ORIGIN` hostname, so a token minted for another form or site is rejected. Direct `auth.api` calls skip the check because they bypass the HTTP handler.

Tokens are single-use, so `useTurnstile` resets the widget after each request. Without the keys the check is skipped and no widget renders, which is how local dev, CI and E2E run. The production widget is registered for `dash.proudindian.ngo` only; test locally with Cloudflare's [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/).

Turnstile needs `https://challenges.cloudflare.com` in CSP `script-src` and `frame-src`. Verify CSP changes with production headers: the E2E server runs with `NODE_ENV=test` and cannot catch a policy that blocks the widget.

## Session flow

- `_app`'s `beforeLoad` gets session and permissions together from `getCachedAuth()` ([caching](caching.md)). If the permissions can't be read it throws to the error screen; it never treats the user as having none. `_app` has an infinite `staleTime`, so `beforeLoad` reruns only when the auth cache is invalidated.
- zero-cache forwards cookies to `/api/zero/mutate` and `/api/zero/query`, and the app validates the session cookie there. There is no separate JWT.
- Email recovery and admin password resets revoke all of the user's sessions.
- Focusing the login form preloads the destination's route code only. No guards, loaders or Zero run before sign-in.

## Two-factor authentication

Secrets and backup codes are encrypted with `BETTER_AUTH_SECRET` in `private.two_factor`, which never syncs. Replacing that secret outright makes every enrolment unreadable and sends everyone back to enrol; keep the old one readable through Better Auth's versioned secrets.

- **Roles that require it.** Each role has a switch in Settings > Roles that only `super_admin` can change. `super_admin` is always on, in code and on every sync, so a stolen password can't switch the requirement off for everyone.
- **Holders enrol first.** Someone whose role requires it and who hasn't enrolled is given `two_factor_pending` in place of their role by `withTwoFactorGate`, which every server check applies. No role grants that one anything, so every check, Zero included, refuses until enrolment, existing sessions too. Better Auth's own endpoints still see the stored role. `_app` sends the person to `/two-factor-setup`, and a role that requires it can't disable it.
- **Sign-in.** A password that needs a second step sets no session. The login form asks for the code on the same page, so the `redirect` and an assistant's signed OAuth query ride along with the verify request. Sign-in side effects (reactivating the account, recording activity for the inactivity rule) run in the `sign-in-follow-up` plugin, registered after `twoFactor()`, so a password alone triggers neither. A verification link never signs in an account with two-factor on.
- **Lost phone.** A `super_admin` resets it from `/users`, which removes the secret, backup codes and trusted devices and signs the person out everywhere.
- **Audit.** Enrolment changes are audited through `/api/auth` (`apps/web/src/lib/audit-auth.ts`). The sign-in step has no session yet, so it stays outside the ledger.

## Volunteer sign-up

### Age, notice and consent

Self-registration is 18+, and the dashboard doesn't collect dates of birth or gender (DPDP Act: collect only what's needed).

The DPDP Act wants a notice before collection and consent we can prove (s.5, s.6(10)). Unlike GDPR it has no contract or legitimate-interest ground, so even the account rests on consent. Rule 3 wants the notice presented with the form, so the sign-up form shows a summary with the itemised notice one tap away; the website's privacy policy is the long form. A `before` hook refuses `/sign-up/email` without the 18+ declaration and account consent. Analytics and photos are asked where they come up, not at sign-up.

Answers are appended to `private.consent_record`, one row per answer and never updated, each naming the notice version. The latest row is the current answer; a purpose with no row counts as no. Change the notice text only together with a new `CONSENT_NOTICE_VERSION`, and move the changed purposes' entries in `PURPOSE_NOTICE_VERSIONS` to it, so only those questions are asked again.

Anyone whose account consent is missing or predates the current wording (earlier sign-ups, admin and assistant sign-ups) is sent to `/privacy-consent` by `_app`. Kalakriti's external accounts are exempt. Settings > Privacy withdraws each optional consent as easily as it was given (s.6(4)).

Saying no to WhatsApp groups, at sign-up, on `/privacy-consent` or in Settings, asks once more in a dialog that explains all volunteer communication runs through the groups. People had pressed no without reading. One extra confirmation keeps withdrawal easy while making the consequence clear.

### Link parameters

Each is optional and independent. Invalid values are dropped and the page still loads.

| Param | Effect |
|---|---|
| `?group=` | Stored on `user.registrationGroup`. Never touches events |
| `?eventId=<uuid>&sig=` | A signed sign-up link. Enrols the new user on the event after sign-up, if it is open and has not started |
| `?interestEventId=<uuid>[&occDate=]` | Website sign-up links. Files event interest after verification |

`?eventId=` enrolment:

- `sig` is an HMAC of the event ID under `EVENT_SIGNUP_LINK_SECRET`. Event IDs are public (the events feed, the Kalakriti schedule), so a bare ID enrols no one. A link can't be revoked on its own; rotating the secret ends every link.
- Handing a link out is audited.
- For a Kalakriti-linked event it also adds an Edition membership and promotes `unoriented_volunteer` to `volunteer`. Promotion revokes sessions in the same transaction, then invalidates role caches and enqueues jobs after commit.
- Enrolment is fire-and-forget and never fails sign-up.

`?interestEventId=`:

- Nothing is written at sign-up; the redirect travels through the verification email.
- `/verify-email` verifies on a button press, never on load: verifying signs the account in, and mail scanners open links. Better Auth's `GET /api/auth/verify-email` is in `disabledPaths`, or a link to it could sign a visitor into someone else's account.
- Interest is filed on the first verification only, and never enrols; a team lead approves as usual.

### Event redirects

`@pi-dash/shared/event-redirect` is the single validator for sign-up redirects. On an unverified sign-in Better Auth re-sends verification; the login form passes the redirect in the `x-auth-event-redirect` header, because a `callbackURL` would make the client redirect plugin reload the page.

### Audit

Unauthenticated sign-up stays outside the audit ledger. Never put group text in `audit_log`.

## Impersonation

The admin plugin stores the impersonator in `session.impersonated_by`, and the impersonator gets exactly the target's permissions. There is no UI entry point. Audit entries snapshot actor and impersonator, so deleting a user does not erase attribution.

Open: before adding a UI, decide which actions to block while impersonating (such as changing the target's password) and how the session ends.

## Users and access

### User admin

The private user list is read through a server function and refreshes on mutations, focus and an interval, because private fields don't receive Zero updates. None of those fields enter the shared Zero user projection ([data layer](data-layer.md#schema)). Avatar fallbacks are rendered on the server, so no third party sees the email or its hash.

- A role change revokes the user's sessions and invalidates both roles' permission caches.
- No action can assign or act on `external_user`.
- Delete is refused while `userHasExpensesInBooks` finds a posted expense the user raised or recorded: those rows cascade with the user, and the next posting run would reverse money that really left the bank. Ban the account instead.
- Delete is also refused while other records reference the user. It is tried first in a rolled-back transaction, because better-auth's `removeUser` drops sessions and logins before the user row.

### Roles

Admin-tier and technical roles can't be edited, and system roles or roles with users can't be deleted. Checks and the role order are in [authorization](authorization.md).

### Orientation

New sign-ups get `unoriented_volunteer` and join the orientation WhatsApp group. An admin orients a volunteer by changing their role to `volunteer`, and the orientation job moves them to the all-volunteers group. Kalakriti enrolment or responsibility ([roster and orientation](kalakriti-registration.md#volunteer-roster-and-orientation)) and being marked present at an event ([attendance](teams-and-events.md#attendance)) also promote, with the same transaction and post-commit effects. Nothing demotes automatically.

Only a promotion takes someone out of the orientation group. Admins and orientation hosts stay in it on purpose, so a path that merely puts someone in their default group, such as a yes to WhatsApp groups, passes `joinOnly`.

## Data rights

The DPDP Act lets people see, correct and erase their data, name a nominee and complain (s.11 to 14). Rule 14(3) caps our answer at 90 days, which the privacy policy publishes; we aim for 30.

`/data-requests` is the log. Only `super_admin` holds its permission by default. Requests that arrive by email are logged by hand; a refusal must give the reason and point to the Data Protection Board. Each entry copies the requester's name and contact, so it still says who asked after the account is gone. Self-service requests log themselves.

- **Download my data** answers the access right with what the person gave or made. It leaves out secrets, what staff recorded about them and other people's data. `DATA_RECIPIENTS` in it must match the privacy policy.
- **Nominee** (s.14, Rule 14(4)): nothing acts on it automatically. When a nominee writes in, log it as their request and ask for a death certificate or medical evidence before answering.
- **Delete my account** scrubs rather than deletes, because claims, payments and attendance point at the user row and finance and outcome records must survive. `eraseOwnAccount` (`apps/web/src/functions/my-data.ts`) refuses admin roles, trustees and anyone with a claim or payment in progress. Follow-ups run best-effort after commit, including deleting the PostHog person by a retrying job ([PostHog](observability.md#posthog)). The request log is the one place the person stays named.

### Retention

The retention schedule (DPDP s.8(7)) is in `@pi-dash/shared/retention`. Rule 8(3) wants processing logs kept at least a year, so the nightly `apply-retention` job keeps 13 months of sessions and RSVP votes and removes actors' names from older audit entries outside money and governance ([audit ledger](audit-log.md#row-lifecycle)). Data requests are deleted 3 years after they close. Gift a Smile children's names, centre, class and gender, donors' words and contact details, company greetings and Fundraiser organisers' email and phone are deleted 90 days after the Campaign's last handover day (owner decision); the receipt needs none of them, since the donor's record holds its details, and payment and receipt records keep the tax retention. Open: money records (10 years under Rule 17AA) and Kalakriti data are not pruned yet.

The weekly `review-inactive-accounts` job applies the trust's own inactivity rule, which is not a legal duty: three years without a sign-in earns a warning email, and 30 days later the account is erased like Delete my account, without a data-request entry. Admin tiers, technical roles and banned accounts are skipped; trustees and anyone with a claim or payment in progress are warned but kept. Sign-ins are recorded in `private.account_activity` because sessions are pruned after 13 months; it was seeded from sessions, so pruned evidence never makes someone look inactive. A suppressed address is never warned, so that account is never erased.
