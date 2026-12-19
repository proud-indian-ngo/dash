import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "../../fixtures/test";
import { lockGiftCampaign } from "../../helpers/gift-a-smile-lock";
import { ListPage } from "../../pages/list-page";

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
const WEBHOOK_SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET ?? "e2e-razorpay-webhook-secret";
/** The stand-in key secret of `giftRazorpay` under the E2E fake. */
const KEY_SECRET = "e2e-razorpay-key-secret";
const PRICE = 85_000;
const [W1, W2, W3, W4] = ["e2eful01", "e2eful02", "e2eful03", "e2eful04"];

interface Basket {
  basketId: string;
  orderId: string;
}
interface FakePayment {
  id: string;
}

test.describe("Gift a Smile needs attention and refunds", () => {
  let release: (() => Promise<void>) | undefined;

  test.beforeAll(async ({ browser: _browser }, testInfo) => {
    if (testInfo.project.name !== "finance_admin") {
      return;
    }
    // The other Gift a Smile files hold the lock for their whole run.
    testInfo.setTimeout(300_000);
    release = await lockGiftCampaign(testInfo.project.use.baseURL);
    await giftFixture("fulfilment");
    // The comparison reads every payment the fake holds; start from none.
    const fake = (process.env.RAZORPAY_E2E_API_URL ?? "").replace(/\/v1$/, "");
    await fetch(`${fake}/__reset`, { method: "POST" });
  });

  test.afterAll(async () => {
    await release?.();
  });

  test("a missed payment, a refund, a mismatch and an unmatched payment", async ({
    browser,
    page,
    playwright,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "finance_admin",
      "Runs once, as finance: refunds need finance.manage"
    );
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
    const basketFor = async (wishes: string[]) => {
      const response = await donor.post(`${API}/baskets`, {
        data: {
          donor: {
            email: "kavya.example@example.com",
            name: "Kavya Example",
            phone: "9845012345",
          },
          fundraiser: null,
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
      expect(response.status()).toBe(201);
      return (await response.json()) as Basket;
    };
    const pay = async (orderId: string, amount?: number) =>
      (await (
        await donor.post(`${fake}/__pay`, {
          data: { amount, orderId, status: "captured" },
        })
      ).json()) as FakePayment;
    const stateOf = async (basketId: string) =>
      (await (await donor.get(`${API}/baskets/${basketId}`)).json()) as {
        funded: string[];
        refunded: string[];
        status: string;
      };
    const items = page.getByTestId("gift-attention-row");

    let first: Basket;
    let firstPayment: FakePayment;
    await test.step("the Razorpay check settles a payment no webhook reported", async () => {
      first = await basketFor([W1]);
      firstPayment = await pay(first.orderId);
      expect(await stateOf(first.basketId)).toMatchObject({ status: "open" });
      await page.goto("/gift-a-smile/attention");
      await expect(page.getByText("Nothing needs attention.")).toBeVisible();
      await page.getByRole("button", { name: "Check Razorpay now" }).click();
      await expect(
        page.getByText("Razorpay checked: 1 settled, 0 need attention")
      ).toBeVisible();
      expect(await stateOf(first.basketId)).toMatchObject({
        funded: [W1],
        status: "paid",
      });
    });

    await test.step("a coordinator is offered no refund", async () => {
      const login = await giftFixture<{ email: string; password: string }>(
        "coordinator"
      );
      const context = await browser.newContext({
        baseURL: testInfo.project.use.baseURL,
        storageState: { cookies: [], origins: [] },
      });
      const signIn = await context.request.post("/api/auth/sign-in/email", {
        data: login,
      });
      expect(signIn.ok()).toBe(true);
      const coordinator = await context.newPage();
      await coordinator.goto("/gift-a-smile/wishes");
      const row = coordinator
        .getByRole("row")
        .filter({ hasText: "Giftchild1" });
      await expect(row).toContainText("Funded");
      await row.getByRole("button").last().click();
      await expect(
        coordinator.getByRole("menuitem", { name: "Correct" })
      ).toBeVisible();
      await expect(
        coordinator.getByRole("menuitem", { name: "Refund" })
      ).toHaveCount(0);
      await context.close();
    });

    await test.step("an admin refunds a Wish; it is Available again", async () => {
      const context = await browser.newContext({
        baseURL: testInfo.project.use.baseURL,
        storageState: path.resolve(
          import.meta.dirname,
          "../../.auth/admin.json"
        ),
      });
      const admin = await context.newPage();
      await admin.goto("/gift-a-smile/wishes");
      const list = new ListPage(admin);
      const row = admin.getByRole("row").filter({ hasText: "Giftchild1" });
      await expect(row).toContainText("Funded");
      await list.openRowActionAndClick(row, "Refund");
      await admin
        .getByRole("alertdialog")
        .getByRole("button", { name: "Refund" })
        .click();
      await expect(admin.getByText("Refund sent")).toBeVisible();
      await expect(row).toContainText("Available");
      await context.close();
      const refunds = (await (
        await donor.get(`${fake}/__refunds?payment=${firstPayment.id}`)
      ).json()) as { amount: number }[];
      expect(refunds).toEqual([expect.objectContaining({ amount: PRICE })]);
      expect(await stateOf(first.basketId)).toMatchObject({
        funded: [],
        refunded: [W1],
        status: "refunded",
      });
    });

    await test.step("a payment of another amount waits, then is assigned Wishes", async () => {
      const basket = await basketFor([W2]);
      const payment = await pay(basket.orderId, 2 * PRICE);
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
      expect(await confirmed.json()).toMatchObject({ status: "pending" });
      await page.goto("/gift-a-smile/attention");
      await expect(items).toHaveCount(1);
      await expect(items).toContainText("Amount differs from the Basket");
      await expect(items).toContainText("₹1,700.00");
      await items.getByRole("button", { name: "Assign Wishes" }).click();
      const dialog = page.getByRole("dialog", { name: "Assign Wishes" });
      const assign = dialog.getByRole("button", { name: "Assign Wishes" });
      await expect(assign).toBeDisabled();
      await dialog.getByText("Giftchild3").click();
      await dialog.getByText("Giftchild4").click();
      await expect(dialog.getByTestId("gift-assign-total")).toContainText(
        "Picked ₹1,700.00 of ₹1,700.00 paid"
      );
      await assign.click();
      await expect(page.getByText("Nothing needs attention.")).toBeVisible();
      expect(await stateOf(basket.basketId)).toMatchObject({
        funded: [W3, W4],
        status: "paid",
      });
    });

    await test.step("a payment for an unknown Basket is kept as a general donation", async () => {
      const body = JSON.stringify({
        contains: ["payment"],
        entity: "event",
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              amount: PRICE,
              captured: true,
              created_at: Math.floor(Date.now() / 1000),
              currency: "INR",
              id: `pay_e2eunmatched${Date.now()}`,
              notes: { gift_basket: "gas_unknownbasket" },
              order_id: null,
              status: "captured",
            },
          },
        },
      });
      const delivered = await donor.post("/api/razorpay/webhook", {
        data: Buffer.from(body, "utf8"),
        headers: {
          "content-type": "application/json",
          "x-razorpay-event-id": `evt_${Date.now()}`,
          "x-razorpay-signature": createHmac("sha256", WEBHOOK_SECRET)
            .update(body)
            .digest("hex"),
        },
      });
      expect(delivered.status()).toBe(200);
      await page.reload();
      await expect(items).toHaveCount(1);
      await expect(items).toContainText("No Basket for this payment");
      // Nothing to assign to: the payment has no Basket.
      await expect(
        items.getByRole("button", { name: "Assign Wishes" })
      ).toHaveCount(0);
      await items.getByRole("button", { name: "Keep as donation" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Keep as donation" })
        .click();
      await expect(page.getByText("Nothing needs attention.")).toBeVisible();
    });

    await test.step("a failed automatic refund is retried for the taken Wish alone", async () => {
      // Razorpay refuses the automatic refund, and only that one.
      await donor.post(`${fake}/__fail-refunds`, {
        data: { suffix: "_taken" },
      });
      const confirm = async (basket: Basket, payment: FakePayment) =>
        (await (
          await donor.post(`${API}/baskets/${basket.basketId}/confirm`, {
            data: {
              razorpay_order_id: basket.orderId,
              razorpay_payment_id: payment.id,
              razorpay_signature: createHmac("sha256", KEY_SECRET)
                .update(`${basket.orderId}|${payment.id}`)
                .digest("hex"),
            },
          })
        ).json()) as { funded: string[]; refunded: string[]; status: string };
      // Two Wishes are held, the Hold lapses, and someone else pays for one.
      const slow = await basketFor([W1, W2]);
      await giftFixture("lapse-holds");
      const quick = await basketFor([W2]);
      expect(await confirm(quick, await pay(quick.orderId))).toMatchObject({
        funded: [W2],
      });
      const late = await pay(slow.orderId);
      expect(await confirm(slow, late)).toMatchObject({
        funded: [W1],
        refunded: [W2],
        status: "partly_refunded",
      });
      const refundsOf = async () =>
        (
          (await (
            await donor.get(`${fake}/__refunds?payment=${late.id}`)
          ).json()) as { amount: number }[]
        ).map((refund) => refund.amount);
      await expect
        .poll(() => giftFixture("refund-jobs-settled"), { timeout: 90_000 })
        .toBe(true);
      expect(await refundsOf()).toEqual([]);
      await page.goto("/gift-a-smile/attention");
      await expect(items).toHaveCount(1);
      await expect(items).toContainText("Automatic refund failed");
      await expect(items).toContainText("₹850.00");

      // Meanwhile finance refunds the Wish the donor did get.
      await page.goto("/gift-a-smile/wishes");
      const row = page.getByRole("row").filter({ hasText: "Giftchild1" });
      await new ListPage(page).openRowActionAndClick(row, "Refund");
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Refund" })
        .click();
      await expect(page.getByText("Refund sent")).toBeVisible();
      expect(await refundsOf()).toEqual([PRICE]);

      // Razorpay is back: the retry sends the taken Wish's price, not both.
      await donor.post(`${fake}/__fail-refunds`, { data: { suffix: null } });
      await page.goto("/gift-a-smile/attention");
      await items.getByRole("button", { name: "Retry refund" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Refund" })
        .click();
      await expect(page.getByText("Nothing needs attention.")).toBeVisible();
      expect(await refundsOf()).toEqual([PRICE, PRICE]);
      expect(await stateOf(slow.basketId)).toMatchObject({
        funded: [],
        refunded: [W1, W2],
        status: "refunded",
      });
    });
    await donor.dispose();
  });
});
