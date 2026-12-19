import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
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
const [W1, W2] = ["e2eful01", "e2eful02"];
const BELLANDUR = "Bellandur, Bengaluru";
/** A synthetic 8 by 8 image standing in for a group photo. */
const PHOTO = path.resolve(
  import.meta.dirname,
  "../../fixtures/images/payment-screenshot.png"
);
const PHOTO_ALT = "Children at the Bellandur centre with their gifts";
const WHITEFIELD = "Whitefield, Bengaluru";

test.describe("Gift a Smile fulfilment", () => {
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

  test("messages, close, buying, Cards, handover and results", async ({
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
    const donor = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: { cookies: [], origins: [] },
    });

    const payFor = async (wish: string, body: Record<string, unknown>) => {
      const created = await donor.post(`${API}/baskets`, {
        data: {
          donor: {
            email: "kavya.example@example.com",
            name: "Kavya Example",
            phone: "9845012345",
          },
          fundraiser: null,
          messages: {},
          // A notice published after the handover note was added to it.
          noticeVersion: "2026-12-11",
          address: {
            city: "Bengaluru",
            line1: "12 Sample Street",
            pincode: "560103",
            state: "Karnataka",
          },
          receipt: null,
          turnstileToken: "e2e",
          wishes: [wish],
          ...body,
        },
      });
      expect(created.status()).toBe(201);
      const basket = (await created.json()) as {
        basketId: string;
        orderId: string;
      };
      const payment = (await (
        await donor.post(`${fake}/__pay`, {
          data: { orderId: basket.orderId, status: "captured" },
        })
      ).json()) as { id: string };
      const confirmed = await donor.post(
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
      expect(await confirmed.json()).toMatchObject({
        funded: [wish],
        status: "paid",
      });
      return basket.basketId;
    };

    let staying = "";
    let optingOut = "";
    await test.step("two donors pay: one types a sign-off, one writes a Message", async () => {
      staying = await payFor(W1, {
        message: null,
        signOff: { kind: "custom", text: "The Example family" },
      });
      optingOut = await payFor(W2, {
        message: "Call me on 9845012345 when it arrives",
        signOff: { kind: "first_name" },
      });
    });

    await test.step("a coordinator approves one Message and edits the flagged one", async () => {
      await page.goto("/gift-a-smile/messages");
      const messages = page.getByTestId("gift-message");
      await expect(messages).toHaveCount(2);
      // The flagged Message comes first.
      const flagged = messages.first();
      await expect(flagged).toContainText("Giftchild2");
      await expect(flagged).toContainText("Phone number");
      await flagged.getByRole("button", { name: "Edit" }).click();
      const dialog = page.getByRole("dialog", { name: "Edit Message" });
      await dialog.getByLabel("Message").fill("Enjoy your new bag, champ!");
      await dialog.getByRole("button", { name: "Save and approve" }).click();
      await expect(messages).toHaveCount(1);
      // A typed sign-off waits for a coordinator even without a Message.
      await expect(messages.first()).toContainText("Giftchild1");
      await expect(messages.first()).toContainText("No Message.");
      await expect(messages.first()).toContainText("The Example family");
      await messages.first().getByRole("button", { name: "Approve" }).click();
      await expect(page.getByText("No Messages are waiting.")).toBeVisible();
    });

    await test.step("closing covers the Wishes nobody paid for", async () => {
      await page.goto("/gift-a-smile");
      await page.getByRole("button", { name: "Close wishlist" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Close wishlist" })
        .click();
      await expect(page.getByText("Wishlist closed")).toBeVisible();
      const refused = await donor.post(`${API}/baskets`, {
        data: { wishes: ["e2eful03"] },
      });
      expect([403, 422]).toContain(refused.status());
    });

    await test.step("the buying list ticks a line, unticks one child and notes a substitute", async () => {
      await page.goto("/gift-a-smile/buying");
      const groups = page.getByTestId("gift-buying-group");
      await expect(groups).toHaveCount(3);
      const bags = groups.filter({ hasText: BELLANDUR }).filter({
        hasText: "School bag",
      });
      await expect(bags).toContainText("2 to buy · 0 bought");
      await bags.getByRole("button", { name: "Mark 2 bought" }).click();
      await expect(bags).toContainText("0 to buy · 2 bought");
      await bags.getByText("Children (2)").click();
      const child = bags
        .getByRole("listitem")
        .filter({ hasText: "Giftchild1" });
      await child.getByRole("button", { name: "Untick" }).click();
      await expect(bags).toContainText("1 to buy · 1 bought");
      await child.getByRole("button", { name: "Substitute note" }).click();
      const dialog = page.getByRole("dialog", {
        name: "Substitute for Giftchild1",
      });
      await dialog.getByLabel("Substitute").fill("Blue bag, red was sold out");
      await dialog.getByRole("button", { name: "Save note" }).click();
      await expect(bags).toContainText(
        "Substitute: Blue bag, red was sold out"
      );
      // Everything left is bought, line by line.
      for (const group of [
        bags,
        groups.filter({ hasText: "Cricket bat" }),
        groups.filter({ hasText: WHITEFIELD }),
      ]) {
        await group.getByRole("button", { name: "Mark 1 bought" }).click();
        await expect(group).toContainText("0 to buy");
      }
      await expect(
        page.getByRole("button", { name: /^Mark \d bought$/ })
      ).toHaveCount(0);
    });

    await test.step("Cards print per Neighbourhood, for coordinators only", async () => {
      await page.goto("/gift-a-smile/handover");
      const row = page
        .getByTestId("gift-handover-row")
        .filter({ hasText: BELLANDUR });
      const href = await row
        .locator("a", { hasText: "Cards" })
        .getAttribute("href");
      expect(href).toContain("/api/gift-cards?");
      const pdf = await page.request.get(href ?? "");
      expect(pdf.status()).toBe(200);
      expect(pdf.headers()["content-type"]).toContain("application/pdf");
      expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
      expect((await donor.get(href ?? "")).status()).toBe(401);
    });

    await test.step("each Neighbourhood is handed over, then the Campaign", async () => {
      for (const neighbourhood of [BELLANDUR, WHITEFIELD]) {
        const row = page
          .getByTestId("gift-handover-row")
          .filter({ hasText: neighbourhood });
        await row.getByRole("button", { name: "Mark handed over" }).click();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Mark handed over" })
          .click();
        await expect(
          row.getByText("Handed over", { exact: true })
        ).toBeVisible();
      }
      await page.goto("/gift-a-smile");
      await expect(
        page.getByRole("heading", { name: "Results" })
      ).toBeVisible();
    });

    let photoUrl = "";
    await test.step("a photo is checked by a coordinator before it is public", async () => {
      await page.getByRole("button", { name: "Add photo" }).click();
      const dialog = page.getByRole("dialog", { name: "Add photo" });
      await dialog.getByLabel("Image").setInputFiles(PHOTO);
      // A description naming a child on the list is refused.
      await dialog
        .getByLabel("What the photo shows")
        .fill("Giftchild1 with her gift");
      await dialog.getByRole("button", { name: "Add photo" }).click();
      await expect(page.getByText(/names a child on the list/)).toBeVisible();
      await dialog.getByLabel("Image").setInputFiles(PHOTO);
      await dialog.getByLabel("What the photo shows").fill(PHOTO_ALT);
      await dialog.getByRole("button", { name: "Add photo" }).click();
      await expect(dialog).toBeHidden();
      const row = page.getByRole("listitem").filter({ hasText: PHOTO_ALT });
      await expect(row.getByText("Waiting for a check")).toBeVisible();
      photoUrl =
        (await row.getByRole("img", { name: PHOTO_ALT }).getAttribute("src")) ??
        "";
      expect(photoUrl).toMatch(/\/api\/gift-a-smile\/photos\/[0-9a-f-]{36}$/);
      // The coordinator sees it to check it; the public does not.
      const preview = await page.request.get(photoUrl);
      expect(preview.status()).toBe(200);
      expect(preview.headers()["cache-control"]).toContain("no-store");
      expect((await donor.get(photoUrl)).status()).toBe(404);
      await row.getByRole("button", { name: "Row actions" }).click();
      await page.getByRole("menuitem", { name: "Approve" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Approve" })
        .click();
      await expect(row.getByText("Approved", { exact: true })).toBeVisible();
      // Approved, but the results are not out yet.
      expect((await donor.get(photoUrl)).status()).toBe(404);
    });

    await test.step("results reach the feed and the delivery note goes once", async () => {
      await page.getByRole("button", { name: "Publish results" }).click();
      const dialog = page.getByRole("dialog", { name: "Publish results" });
      await dialog
        .getByLabel("Photos link")
        .fill("https://photos.example.com/gift-a-smile");
      await dialog.getByRole("button", { name: "Publish results" }).click();
      await expect(
        page.getByText(/Published on .* with 1 approved photo\./)
      ).toBeVisible();
      await expect
        .poll(
          async () =>
            (await (await donor.get(`${API}/feed`)).json()).campaign?.results,
          { timeout: 30_000 }
        )
        .toMatchObject({
          byDonors: 2,
          covered: 2,
          granted: 4,
          neighbourhoods: [BELLANDUR, WHITEFIELD],
          photos: [{ alt: PHOTO_ALT, url: photoUrl }],
        });
      // Served from the dashboard's origin, the same bytes that were uploaded.
      const served = await donor.get(photoUrl);
      expect(served.status()).toBe(200);
      expect(served.headers()["content-type"]).toBe("image/png");
      expect(served.headers()["cache-control"]).toContain("public");
      expect(Buffer.compare(await served.body(), await readFile(PHOTO))).toBe(
        0
      );
      // One donor says no through the link in the confirmation. Opening
      // the link asks; only the button records the choice.
      const link = await giftFixture<string>("handover-note-link", optingOut);
      await page.goto(link);
      await expect(
        page.getByRole("heading", { name: "The note after the handover" })
      ).toBeVisible();
      await page.getByRole("button", { name: "Do not send it to me" }).click();
      await expect(
        page.getByRole("heading", { name: "You will not get the note" })
      ).toBeVisible();
      expect((await donor.get(`${link}0`)).status()).toBe(404);
      await page.goto("/gift-a-smile");
      await page.getByRole("button", { name: "Send delivery note" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Send delivery note" })
        .click();
      await expect(page.getByText(/Delivery note sent on/)).toBeVisible();
      // Queued for the donor who is due it, not for the one who said no.
      expect(await giftFixture("handover-note-queued", staying)).toBe(true);
      expect(await giftFixture("handover-note-queued", optingOut)).toBe(false);
    });

    await test.step("donors' words, contact details and children's details go 90 days after the handover", async () => {
      // Run after the delivery note, which is the last thing that needs them.
      interface Held {
        children: number;
        contact: number;
        paid: number;
        wishes: number;
        words: number;
      }
      const retention = await giftFixture<{
        kept: Held;
        pruned: Held;
        run: { giftBaskets: number; giftCards: number; giftChildren: number };
      }>("retention");
      expect(retention.kept.children).toBe(retention.kept.wishes);
      expect(retention.kept.contact).toBeGreaterThan(0);
      expect(retention.kept.words).toBeGreaterThan(0);
      // The Wishes and payment records stay; the personal details do not.
      expect(retention.pruned).toEqual({
        children: 0,
        contact: 0,
        paid: retention.kept.paid,
        wishes: retention.kept.wishes,
        words: 0,
      });
      expect(retention.run.giftChildren).toBe(retention.kept.children);
      expect(retention.run.giftBaskets).toBe(retention.kept.contact);
      await page.goto("/gift-a-smile");
      await expect(page.getByText(/Delivery note sent on/)).toBeVisible();
      await page.goto("/gift-a-smile/wishes");
      await expect(page.getByText("Name deleted").first()).toBeVisible();
    });
    await donor.dispose();
  });
});
