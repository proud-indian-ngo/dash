# Assistants (MCP)

> **Load when**: `/api/mcp`, MCP tools, ChatGPT or Claude connectors, `apps/web/src/lib/server/mcp/`.
> **Related**: `recurring-events.md#public-feed`, `caching.md#rate-limiter`, `auth.md`

ChatGPT, Claude and other assistants connect to the dashboard's MCP server at `/api/mcp`, so a person can ask about Proud Indian, see upcoming sessions, sign up, join a session once their account is connected, and get the donation link without leaving the chat.

## Transport

- The server is stateless: a fresh one per request.
- It keeps the SDK's default `legacy: "stateless"`, which also serves 2025-era clients. ChatGPT and Claude document only the 2025 protocol, so `legacy: "reject"` would cut them off.
- Assistants call from their providers' servers and send no `Origin`. A foreign `Origin` is refused, which stops other websites calling it from a visitor's browser.
- The per-IP rate limit is higher than the public feed's because one provider IP carries every user of that assistant.

## Tools

Both directories require explicit `readOnlyHint`, `destructiveHint` and `openWorldHint`, and a title both at the top level (ChatGPT) and in `annotations` (Claude). `start_volunteer_signup` is open-world because it emails whatever address the person gives, which OpenAI counts as an arbitrary destination. Descriptions say what a tool does, never how the model should behave: Claude's directory rejects instructions to the model. ChatGPT reads `_meta.securitySchemes` to know which tools need a connected account.

- `about_proud_indian` passes through the website's `llms.txt`, so the organisation's facts live on the website and the answers change when it does.
- `get_donation_link` returns the website's donate section, not its `/donate` redirect to Razorpay, since both directories refuse links straight to a payment page.

## Sign-up by an assistant

`start_volunteer_signup` ends where a website sign-up link does: a verification email whose link files the interest ([link parameters](auth.md#link-parameters)). It asks only for what the form requires, with an 18+ declaration in place of a date of birth ([age, notice and consent](auth.md#age-notice-and-consent)), because both directories want minimal collection.

- The account is created with **no password**: a password typed into a chat would pass through the provider. Verifying signs the account in and sends it to `/set-password`. Having no password is what marks an assistant's sign-up; nothing else is stored.
- The email carries only the link, never a code to read back: OpenAI's guidelines forbid collecting one-time codes.
- Anyone can type someone else's email or phone into a chat, so the welcome and WhatsApp orientation wait for verification.
- The answer is the same whether or not the email or phone has an account, so the tool can't reveal who volunteers.
- An unverified account gets the email again and loses any password first: a password set before anyone proved the inbox may be planted to take the account over once its owner verifies.
- The session is checked with the website sign-up's rules before any account is made.
- Limits are per email, per phone and global, because the per-IP limit can't tell people apart here.
- Like any unauthenticated sign-up, it stays outside the audit ledger.

## Discovery without a connector

`/auth.md` tells an agent how to sign a person up: these tools, or a session's `signUpUrl` from the public feed. It is not the agent registration protocol of that name; Proud Indian has no account an agent signs up for, only the person's.

## Connected accounts

A volunteer connects their account over OAuth 2.1, and the account tools then act as them.

- `@better-auth/mcp` makes Better Auth the authorization server, with `jwt()` signing access tokens. Its tables live in the `private` schema because they hold token and client-secret hashes and the signing key. They hold runtime records like sessions, so they have no seeds.
- Dynamic client registration is open, because ChatGPT and Claude register themselves. It refuses `backchannel_logout_uri` and `jwks_uri`: the provider would fetch them with only syntactic host checks, so a hostname resolving to a private address would reach internal services. CIMD isn't enabled: on Bun it needs an SSRF-safe fetcher of our own, and both clients fall back to DCR. No one can create or edit a client from a session.
- The issuer is `<BETTER_AUTH_URL>/api/auth`, so clients read `/.well-known/oauth-authorization-server/api/auth`; a catch-all `.well-known` route hands discovery to Better Auth.
- The consent page renders in the browser only: the signature covers the raw query, which the router's parsed search doesn't keep.
- Token verification fetches the JWKS from `<BETTER_AUTH_URL>/api/auth/jwks`, so the server must reach its own public URL. Without a valid token, `/api/mcp` returns HTTP 401 with the RFC 9728 challenge before the SDK runs, which makes Claude ask the person to connect.
- ChatGPT waits forever on that 401. It offers to connect only on an error result carrying `_meta["mcp/www_authenticate"]`, so a tokenless account-tool call with `openai/` keys in `_meta` reaches the tool, which returns that challenge. Either way the call is refused.
- `show_interest` runs the app's own `eventInterest.create` mutator, so it gets the app's rules (team members, the safeguarding gate, started sessions) and audit row. Account tools reload the account and refuse a banned or deleted one before its token expires.
- Open: there is no dashboard page to list or revoke connections.

## Directory listings

Proud Indian is listed in ChatGPT's plugin directory and Claude's Connectors Directory.

- The listings link the website's `/assistants/`, `/privacy/` and `/terms/`. A change to what the tools collect or do needs those pages updated first.
- ChatGPT's listing is the plugin package in `docs/listings/chatgpt/`, zipped and uploaded in the OpenAI Platform. Tool changes are picked up by its daily scan; metadata changes need a new package. The portal checks domain ownership via `OPENAI_APPS_CHALLENGE` at `/.well-known/openai-apps-challenge`.
- Claude's listing is entered at claude.ai/directory/manage from `docs/listings/claude.json`; tool changes sync from the server.
- Reviewers sign in with a dedicated volunteer account that needs no email code. Keep it working, or a re-review fails.
