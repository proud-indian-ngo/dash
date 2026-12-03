import { createHmac } from "node:crypto";

import { type APIRequestContext, expect, type Page } from "@playwright/test";

import { E2E_TOTP_SECRET } from "./two-factor-secret";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Decodes the base32 key an `otpauth://` URI or the manual-entry field shows. */
export function base32Key(encoded: string): Buffer {
  let bits = "";
  for (const char of encoded.replace(/[\s=]/g, "").toUpperCase()) {
    const value = BASE32.indexOf(char);
    if (value < 0) {
      throw new Error(`Not base32: ${char}`);
    }
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
}

/** The current RFC 6238 code (SHA-1, 6 digits, 30 seconds). */
export function totpCode(key: Buffer | string = E2E_TOTP_SECRET): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = (hmac.at(-1) ?? 0) & 15;
  const value = hmac.readUInt32BE(offset) & 0x7f_ff_ff_ff;
  return (value % 1_000_000).toString().padStart(6, "0");
}

/**
 * Signs in through the API, answering the two-factor step with the fixture
 * secret when the account has it. Returns the final response.
 */
export async function signInWithApi(
  request: APIRequestContext,
  credentials: { email: string; password: string },
  headers?: Record<string, string>
) {
  const signIn = await request.post("/api/auth/sign-in/email", {
    data: credentials,
    headers,
  });
  if (!signIn.ok()) {
    return signIn;
  }
  const body = (await signIn.json()) as { twoFactorRedirect?: boolean };
  if (!body.twoFactorRedirect) {
    return signIn;
  }
  return await request.post("/api/auth/two-factor/verify-totp", {
    data: { code: totpCode() },
    headers,
  });
}

/** Answers the login page's two-factor step with the fixture secret. */
export async function enterTotpOnLoginPage(page: Page) {
  await expect(
    page.getByRole("heading", { name: "Two-factor authentication" })
  ).toBeVisible();
  await page.getByLabel("Authentication code").fill(totpCode());
  await page.getByRole("button", { name: "Verify and log in" }).click();
}
