import { describe, expect, it, mock } from "bun:test";

// Failure cases: a token Cloudflare refuses passes, a token solved for another
// form's action passes, or a Cloudflare outage lets a public write through.
mock.module("@pi-dash/env/server", () => ({
  env: { TURNSTILE_SECRET_KEY: "test-secret" },
}));

const { verifyTurnstileToken } = await import("./turnstile");

const answering = (body: unknown) =>
  (async () => Response.json(body)) as unknown as typeof fetch;

describe("verifyTurnstileToken", () => {
  it("passes a token Cloudflare accepts for this action", async () => {
    const seen: URLSearchParams[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      seen.push(init.body as URLSearchParams);
      return Response.json({ action: "gift-a-smile", success: true });
    }) as unknown as typeof fetch;
    expect(
      await verifyTurnstileToken(
        "token",
        "gift-a-smile",
        "203.0.113.7",
        fetchImpl
      )
    ).toBe(true);
    expect(seen[0]?.get("response")).toBe("token");
    expect(seen[0]?.get("secret")).toBe("test-secret");
    expect(seen[0]?.get("remoteip")).toBe("203.0.113.7");
  });

  it("refuses a token Cloudflare rejects", async () => {
    const fetchImpl = answering({
      "error-codes": ["invalid-input-response"],
      success: false,
    });
    expect(
      await verifyTurnstileToken("bad", "gift-a-smile", null, fetchImpl)
    ).toBe(false);
  });

  it("refuses a token solved for another action", async () => {
    const fetchImpl = answering({ action: "sign-in", success: true });
    expect(
      await verifyTurnstileToken("token", "gift-a-smile", null, fetchImpl)
    ).toBe(false);
  });

  it("refuses when Cloudflare cannot be reached", async () => {
    const fetchImpl = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    expect(
      await verifyTurnstileToken("token", "gift-a-smile", null, fetchImpl)
    ).toBe(false);
  });
});
