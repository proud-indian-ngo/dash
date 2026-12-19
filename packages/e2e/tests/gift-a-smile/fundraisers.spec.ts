import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "../../fixtures/test";
import { lockGiftCampaign } from "../../helpers/gift-a-smile-lock";

const execFileAsync = promisify(execFile);

async function giftFixture<T = unknown>(action: string, argument?: string) {
  const { stdout } = await execFileAsync(
    "bun",
    [
      "run",
      path.resolve(import.meta.dirname, "../../helpers/gift-a-smile.ts"),
      action,
      ...(argument ? [argument] : []),
    ],
    { env: process.env }
  );
  return JSON.parse(stdout.trim()) as T;
}

const API = "/api/gift-a-smile";
/** The stand-in key secret of `giftRazorpay` under the E2E fake. */
const KEY_SECRET = "e2e-razorpay-key-secret";
const ORGANISER = "ravi.organiser@example.com";
const [QUITTER, WAITER] = ["asha.quits@example.com", "meena.waits@example.com"];
const [W1, W2, W3] = ["e2eful01", "e2eful02", "e2eful03"];

test.describe("Gift a Smile Fundraisers", () => {
  let release: (() => Promise<void>) | undefined;

  test.beforeAll(async ({ browser: _browser }, testInfo) => {
    if (testInfo.project.name !== "admin") {
      return;
    }
    // The other Gift a Smile files hold the lock for their whole run.
    testInfo.setTimeout(300_000);
    release = await lockGiftCampaign(testInfo.project.use.baseURL);
    await giftFixture("fulfilment");
  });

  test.afterAll(async () => {
    await release?.();
  });

  test("an organiser starts one, a coordinator approves it, donors fill it", async ({
    page,
    playwright,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "admin", "Runs once, as admin");
    test.slow();
    const fakeUrl = process.env.RAZORPAY_E2E_API_URL;
    if (!fakeUrl) {
      throw new Error("RAZORPAY_E2E_API_URL is required for this spec");
    }
    const fake = fakeUrl.replace(/\/v1$/, "");
    // The website's visitor: no cookies.
    const visitor = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: { cookies: [], origins: [] },
    });
    const body = {
      email: ORGANISER,
      goal: 5,
      name: "Ravi Organiser",
      phone: "9845012345",
      story: "For my birthday I would like five children to get their Wish.",
      title: "Ravi's Birthday Wishes",
      turnstileToken: "e2e",
    };
    const fundraisers = page.getByTestId("gift-fundraiser");

    let slug = "";
    let token = "";
    await test.step("creation is checked field by field and answers 202", async () => {
      const refused = await visitor.post(`${API}/fundraisers`, {
        data: { ...body, goal: 501, title: "x".repeat(81) },
      });
      expect(refused.status()).toBe(422);
      expect(Object.keys((await refused.json()).fields).sort()).toEqual([
        "goal",
        "title",
      ]);
      const created = await visitor.post(`${API}/fundraisers`, { data: body });
      expect(created.status()).toBe(202);
      expect(created.headers()["set-cookie"]).toBeUndefined();
      const made = await giftFixture<{ slug: string; token: string }>(
        "fundraiser",
        ORGANISER
      );
      slug = made.slug;
      token = made.token;
      expect(slug).toMatch(/^ravis-birthday-wishes-[0-9a-f]{6}$/);
    });

    const publicPage = () => visitor.get(`${API}/fundraisers/${slug}`);
    const manage = `${API}/fundraisers/manage`;

    await test.step("nothing is public before approval; the link confirms the email", async () => {
      expect((await publicPage()).status()).toBe(404);
      expect((await visitor.get(`${manage}/${"x".repeat(43)}`)).status()).toBe(
        404
      );
      const opened = await visitor.get(`${manage}/${token}`);
      expect(opened.status()).toBe(200);
      const view = await opened.json();
      expect(view).toEqual({
        contributors: [],
        funded: 0,
        goal: 5,
        pendingEdit: null,
        slug,
        status: "pending",
        story: body.story,
        title: body.title,
      });
      expect((await publicPage()).status()).toBe(404);
      // Before approval an edit changes the page itself.
      const edited = await visitor.patch(`${manage}/${token}`, {
        data: { title: "Ravi's Birthday Wishlist" },
      });
      expect(await edited.json()).toMatchObject({
        pendingEdit: null,
        status: "pending",
        title: "Ravi's Birthday Wishlist",
      });
      // The browser's preflight for the PATCH is answered.
      const preflight = await visitor.fetch(`${manage}/${token}`, {
        headers: {
          "Access-Control-Request-Method": "PATCH",
          Origin: "http://localhost:4321",
        },
        method: "OPTIONS",
      });
      expect(preflight.status()).toBe(204);
      expect(preflight.headers()["access-control-allow-methods"]).toContain(
        "PATCH"
      );
    });

    await test.step("a coordinator approves it and the page goes public", async () => {
      await page.goto("/gift-a-smile/fundraisers");
      await expect(fundraisers).toHaveCount(1);
      await expect(fundraisers).toContainText("Waiting for approval");
      await expect(fundraisers).toContainText(ORGANISER);
      await expect(fundraisers).toContainText("Ravi's Birthday Wishlist");
      // The organiser rewrites the title after the coordinator read the
      // page: the approval is refused, and the list shows the new words.
      await visitor.patch(`${manage}/${token}`, {
        data: { title: "Ravi's Birthday Wishes" },
      });
      await fundraisers.getByRole("button", { name: "Approve" }).click();
      await expect(
        page.getByText("The organiser changed this since you read it.")
      ).toBeVisible();
      expect((await publicPage()).status()).toBe(404);
      await expect(fundraisers).toContainText("Ravi's Birthday Wishes");
      await fundraisers.getByRole("button", { name: "Approve" }).click();
      await expect(fundraisers).toContainText("Live");
      const live = await publicPage();
      expect(live.status()).toBe(200);
      expect(await live.json()).toEqual({
        company: null,
        contributors: [],
        funded: 0,
        goal: 5,
        slug,
        status: "live",
        story: body.story,
        title: "Ravi's Birthday Wishes",
      });
    });

    await test.step("Baskets paid through it count, by shown name only", async () => {
      const payFor = async (
        wishes: string[],
        name: string,
        showAs: "first_name" | "friend"
      ) => {
        const created = await visitor.post(`${API}/baskets`, {
          data: {
            donor: {
              email: "kavya.example@example.com",
              name,
              phone: "9845012345",
            },
            fundraiser: { showAs, slug },
            message: null,
            messages: {},
            noticeVersion: "2026-12",
            address: {
              city: "Bengaluru",
              line1: "12 Sample Street",
              pincode: "560103",
              state: "Karnataka",
            },
            receipt: null,
            signOff: { kind: "first_name" },
            turnstileToken: "e2e",
            wishes,
          },
        });
        expect(created.status()).toBe(201);
        const basket = (await created.json()) as {
          basketId: string;
          orderId: string;
        };
        const payment = (await (
          await visitor.post(`${fake}/__pay`, {
            data: { orderId: basket.orderId, status: "captured" },
          })
        ).json()) as { id: string };
        const confirmed = await visitor.post(
          `${API}/baskets/${basket.basketId}/confirm`,
          {
            data: {
              razorpay_order_id: basket.orderId,
              razorpay_payment_id: payment.id,
              razorpay_signature: createHmac("sha256", KEY_SECRET)
                .update(`${basket.orderId}|${payment.id}`)
                .digest("hex"),
            },
          }
        );
        expect(await confirmed.json()).toMatchObject({ status: "paid" });
      };
      await payFor([W1, W2], "Kavya Example", "first_name");
      await payFor([W3], "Meera Fixture", "friend");
      const text = await (await publicPage()).text();
      expect(JSON.parse(text)).toMatchObject({
        contributors: [
          { name: "Kavya", wishes: 2 },
          { name: "A friend", wishes: 1 },
        ],
        funded: 3,
      });
      // First names and counts only: no surname, contact or amount.
      for (const secret of ["Example", "Meera", "example.com", "9845", "850"]) {
        expect(text).not.toContain(secret);
      }
      const managed = await (await visitor.get(`${manage}/${token}`)).text();
      for (const secret of [ORGANISER, "9845", "850"]) {
        expect(managed).not.toContain(secret);
      }
    });

    await test.step("an edit to a live page waits for a coordinator", async () => {
      const edited = await visitor.patch(`${manage}/${token}`, {
        data: { story: "Three Wishes down, two to go. Thank you all!" },
      });
      expect(await edited.json()).toMatchObject({
        pendingEdit: {
          story: "Three Wishes down, two to go. Thank you all!",
          title: "Ravi's Birthday Wishes",
        },
        story: body.story,
      });
      expect(await (await publicPage()).json()).toMatchObject({
        story: body.story,
      });
      await page.reload();
      await expect(fundraisers).toContainText("Edit waiting for approval");
      await expect(fundraisers).toContainText("3 of 5 Wishes");
      await fundraisers.getByRole("button", { name: "Approve edit" }).click();
      await expect(fundraisers).not.toContainText("Edit waiting for approval");
      expect(await (await publicPage()).json()).toMatchObject({
        story: "Three Wishes down, two to go. Thank you all!",
      });
    });

    let waiting = "";
    await test.step("a page closed before approval is deleted, never public", async () => {
      const unread = async (email: string, title: string) => {
        const created = await visitor.post(`${API}/fundraisers`, {
          data: { ...body, email, title },
        });
        expect(created.status()).toBe(202);
        const made = await giftFixture<{ slug: string; token: string }>(
          "fundraiser",
          email
        );
        expect((await visitor.get(`${manage}/${made.token}`)).status()).toBe(
          200
        );
        return made;
      };
      const quit = await unread(QUITTER, "Asha's Unread Page");
      const closed = await visitor.patch(`${manage}/${quit.token}`, {
        data: { close: true, title: "Never read by anyone" },
      });
      expect(closed.status()).toBe(200);
      expect(await closed.json()).toMatchObject({ status: "closed" });
      expect(
        (await visitor.get(`${API}/fundraisers/${quit.slug}`)).status()
      ).toBe(404);
      expect((await visitor.get(`${manage}/${quit.token}`)).status()).toBe(404);
      waiting = (await unread(WAITER, "Meena's Waiting Page")).slug;
    });

    await test.step("closing the wishlist ends the Fundraiser", async () => {
      await page.goto("/gift-a-smile");
      await page.getByRole("button", { name: "Close wishlist" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Close wishlist" })
        .click();
      await expect(page.getByText("Wishlist closed")).toBeVisible();
      expect(await (await publicPage()).json()).toMatchObject({
        funded: 3,
        status: "closed",
      });
      const late = await visitor.patch(`${manage}/${token}`, {
        data: { title: "Too late" },
      });
      expect(late.status()).toBe(409);
      expect(
        (await visitor.get(`${API}/fundraisers/${waiting}`)).status()
      ).toBe(404);
      expect(
        (await visitor.post(`${API}/fundraisers`, { data: body })).status()
      ).toBe(403);
      await page.goto("/gift-a-smile/fundraisers");
      await expect(fundraisers).toContainText("Closed");
    });
    await visitor.dispose();
  });
});
