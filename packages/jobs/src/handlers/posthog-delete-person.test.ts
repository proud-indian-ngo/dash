import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";

// Ways this could fail an erasure:
// - the request goes to the ingestion host, the wrong project, or a path
//   PostHog doesn't serve, so nothing is deleted;
// - it authenticates with the project key, or leaves out delete_events;
// - a person PostHog never saw counts as a failure and retries forever;
// - a PostHog error or outage is swallowed, so pg-boss never retries;
// - an unconfigured environment (dev, CI, E2E) throws instead of skipping.
const env: Record<string, string | undefined> = {};
mock.module("@pi-dash/env/server", () => ({ env }));
mock.module("./create-handler", () => ({ createNotifyHandler: mock() }));

const { deletePostHogPerson } = await import("./posthog-delete-person");

function configure() {
  env.POSTHOG_APP_HOST = "https://us.posthog.com";
  env.POSTHOG_PERSONAL_API_KEY = "phx_test";
  env.POSTHOG_PROJECT_ID = "386098";
}

describe("deletePostHogPerson", () => {
  afterEach(() => {
    mock.restore();
    for (const key of Object.keys(env)) {
      delete env[key];
    }
  });

  it("asks PostHog to delete the person and their events by user ID", async () => {
    configure();
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ persons_found: 1 }, { status: 202 })
    );

    await deletePostHogPerson({ userId: "user-1" });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(
      "https://us.posthog.com/api/projects/386098/persons/bulk_delete/"
    );
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer phx_test"
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      delete_events: true,
      distinct_ids: ["user-1"],
    });
  });

  it("succeeds when PostHog has no person for the user", async () => {
    configure();
    spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ persons_found: 0 }, { status: 202 })
    );

    await expect(
      deletePostHogPerson({ userId: "never-consented" })
    ).resolves.toBeUndefined();
  });

  it("throws on a PostHog error so the job is retried", async () => {
    configure();
    spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("upstream unavailable", { status: 503 })
    );

    await expect(deletePostHogPerson({ userId: "user-1" })).rejects.toThrow(
      "503"
    );
  });

  it("throws when PostHog can't be reached so the job is retried", async () => {
    configure();
    spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));

    await expect(deletePostHogPerson({ userId: "user-1" })).rejects.toThrow(
      "fetch failed"
    );
  });

  it("skips without calling PostHog when the key or project is unset", async () => {
    const fetch = spyOn(globalThis, "fetch");
    env.POSTHOG_APP_HOST = "https://us.posthog.com";
    env.POSTHOG_PERSONAL_API_KEY = "phx_test";

    await expect(
      deletePostHogPerson({ userId: "user-1" })
    ).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
});
