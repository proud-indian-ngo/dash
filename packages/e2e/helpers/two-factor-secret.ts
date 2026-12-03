/**
 * The authenticator secret the seed gives the admin-tier fixture users, who
 * must have two-factor on to use the dashboard. Better Auth uses the raw
 * string's bytes as the HMAC key. Kept apart from `two-factor.ts` so the seed
 * doesn't load Playwright.
 */
export const E2E_TOTP_SECRET = "pi-dash-e2e-authenticator-secret";
