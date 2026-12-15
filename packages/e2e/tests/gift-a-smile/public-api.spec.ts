import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "../../fixtures/test";
import { lockGiftCampaign } from "../../helpers/gift-a-smile-lock";

const execFileAsync = promisify(execFile);

async function giftFixture(action: "public-draft" | "public-open" | "reset") {
  await execFileAsync(
    "bun",
    [
      "run",
      path.resolve(import.meta.dirname, "../../helpers/gift-a-smile.ts"),
      action,
    ],
    { env: process.env }
  );
}

const FEED = "/api/gift-a-smile/feed";
const STATUS = "/api/gift-a-smile/status";
const WEBSITE = "https://proudindian.ngo";
// The server keeps one copy of the Wishes for ten seconds.
const CACHE_WAIT = { timeout: 20_000 };

test.describe("Gift a Smile public API (read side)", () => {
  let release: (() => Promise<void>) | undefined;

  test.beforeAll(async ({ browser: _browser }, testInfo) => {
    if (testInfo.project.name !== "admin") {
      return;
    }
    // The other Gift a Smile files hold the lock for their whole run.
    testInfo.setTimeout(300_000);
    release = await lockGiftCampaign(testInfo.project.use.baseURL);
    await giftFixture("reset");
  });

  test.afterAll(async () => {
    await release?.();
  });

  test("serves the feed and status with public fields only", async ({
    page,
    playwright,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "admin", "Runs once, as admin");
    test.slow();
    // No cookies: the website's visitors are signed out.
    const anonymous = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: { cookies: [], origins: [] },
    });

    await test.step("no Campaign", async () => {
      await expect
        .poll(async () => (await anonymous.get(FEED)).json(), CACHE_WAIT)
        .toEqual({ campaign: null });
      expect(await (await anonymous.get(STATUS)).json()).toEqual({
        counts: { available: 0, funded: 0, total: 0 },
        funded: [],
        status: "draft",
        unavailable: [],
      });
    });

    await test.step("a draft shows the Campaign and no Wishes", async () => {
      await giftFixture("public-draft");
      await expect
        .poll(async () => (await anonymous.get(FEED)).json(), CACHE_WAIT)
        .toMatchObject({
          campaign: { slug: "e2e-public", status: "draft" },
          wishes: [],
        });
      expect(await (await anonymous.get(STATUS)).json()).toMatchObject({
        counts: { total: 0 },
        status: "draft",
      });
    });

    await test.step("an open Campaign lists its Wishes", async () => {
      await giftFixture("public-open");
      await expect
        .poll(
          async () => (await (await anonymous.get(FEED)).json()).wishes?.length,
          CACHE_WAIT
        )
        .toBe(4);
      const response = await anonymous.get(FEED);
      expect(response.headers()["cache-control"]).toBe("public, max-age=10");
      expect(response.headers()["set-cookie"]).toBeUndefined();
      const text = await response.text();
      // Nothing about a child beyond age and neighbourhood, and no internal id.
      expect(text).not.toContain("Secretchild");
      expect(text).not.toContain("Secretcentre");
      expect(text).not.toContain("019f0000-0030");
      const feed = JSON.parse(text);
      expect(feed.campaign).toEqual({
        closesAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        handoverDates: ["2099-03-01"],
        opensAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        results: null,
        slug: "e2e-public",
        status: "open",
        title: "Gift a Smile public E2E",
      });
      // The withdrawn Wish is gone; a funded one keeps its page.
      expect(feed.wishes.map((wish: { id: string }) => wish.id).sort()).toEqual(
        ["e2eavail", "e2ecovr2", "e2efund2", "e2eheld2"]
      );
      expect(feed.wishes[0]).toEqual({
        age: 9,
        id: expect.any(String),
        item: "School bag",
        neighbourhood: "Bellandur, Bengaluru",
        price: 850,
      });

      const status = await (await anonymous.get(STATUS)).json();
      expect(status.status).toBe("open");
      expect(status.counts).toEqual({ available: 1, funded: 2, total: 4 });
      expect(status.unavailable).toEqual(["e2eheld2"]);
      expect([...status.funded].sort()).toEqual(["e2ecovr2", "e2efund2"]);
    });

    await test.step("CORS names the website and nobody else", async () => {
      const fromWebsite = await anonymous.get(STATUS, {
        headers: { origin: WEBSITE },
      });
      expect(fromWebsite.headers()["access-control-allow-origin"]).toBe(
        WEBSITE
      );
      expect(fromWebsite.headers().vary).toContain("Origin");
      const fromElsewhere = await anonymous.get(STATUS, {
        headers: { origin: "https://elsewhere.example" },
      });
      expect(fromElsewhere.status()).toBe(200);
      expect(
        fromElsewhere.headers()["access-control-allow-origin"]
      ).toBeUndefined();
      const preflight = await anonymous.fetch(FEED, {
        headers: { origin: WEBSITE },
        method: "OPTIONS",
      });
      expect(preflight.status()).toBe(204);
      expect(preflight.headers()["access-control-allow-methods"]).toBe(
        "GET, OPTIONS"
      );
      expect((await anonymous.post(FEED, { data: {} })).status()).toBe(405);
    });
    await anonymous.dispose();

    await test.step("the coordinator sees the same Wishes", async () => {
      await page.goto("/gift-a-smile/wishes");
      // Names stay here, on the coordinator's screen.
      await expect(page.getByText("Secretchild0 Synthetic")).toBeVisible();
    });
  });
});
