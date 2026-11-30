// biome-ignore-all lint/style/useFilenamingConvention: TanStack excludes route tests by leading hyphen.
import { describe, expect, it, mock } from "bun:test";

mock.module("@/lib/api-auth", () => ({ requireSession: mock() }));
mock.module("@pi-dash/db", () => ({ db: { query: { user: {} } } }));
mock.module("@pi-dash/env/server", () => ({
  env: { AVATAR_FALLBACK_SEED: "fallback-seed" },
}));

import { type AvatarHandlerDeps, handleAvatarRequest } from "./avatar";

const avatarUser = { email: "member@example.com" };

const deps = (
  overrides: Partial<AvatarHandlerDeps> = {}
): AvatarHandlerDeps => ({
  findUser: async () => avatarUser,
  requireSession: async () => ({ session: { user: { id: "viewer-1" } } }),
  ...overrides,
});

describe("handleAvatarRequest", () => {
  it("requires authentication before looking up a user", async () => {
    const findUser = mock();
    const response = await handleAvatarRequest(
      new Request("https://example.test/api/avatar?userId=user-1"),
      deps({
        findUser,
        requireSession: async () => ({
          error: Response.json({ error: "Unauthorized" }, { status: 401 }),
        }),
      })
    );

    expect(response.status).toBe(401);
    expect(findUser).not.toHaveBeenCalled();
  });

  it("rejects the old private email and gender query contract", async () => {
    const findUser = mock();
    const response = await handleAvatarRequest(
      new Request(
        "https://example.test/api/avatar?email=member%40example.com&gender=female"
      ),
      deps({ findUser })
    );

    expect(response.status).toBe(400);
    expect(findUser).not.toHaveBeenCalled();
  });

  it("renders the avatar locally and stably for a user", async () => {
    const request = new Request(
      "https://example.test/api/avatar?userId=user-1"
    );
    const response = await handleAvatarRequest(request, deps());
    const svg = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(svg).toStartWith("<svg");
    expect(svg).not.toContain("<script");

    const again = await handleAvatarRequest(request, deps());
    expect(await again.text()).toBe(svg);
  });

  it("returns 404 for an unknown user", async () => {
    const response = await handleAvatarRequest(
      new Request("https://example.test/api/avatar?userId=missing"),
      deps({ findUser: async () => undefined })
    );

    expect(response.status).toBe(404);
  });
});
