import { env } from "@pi-dash/env/server";

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5000;

/**
 * Checks a Turnstile token for a public write outside Better Auth (which
 * checks its own). Without `TURNSTILE_SECRET_KEY`, allowed only outside
 * production, every token passes. A Cloudflare outage refuses the write.
 */
export async function verifyTurnstileToken(
  token: string,
  action: string,
  ip: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return true;
  }
  const form = new URLSearchParams({ response: token, secret });
  if (ip) {
    form.set("remoteip", ip);
  }
  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      body: form,
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result = (await response.json()) as {
      action?: string;
      success?: boolean;
    };
    return result.success === true && result.action === action;
  } catch {
    return false;
  }
}
