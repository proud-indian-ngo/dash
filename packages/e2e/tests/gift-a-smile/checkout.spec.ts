import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

import type { APIRequestContext } from "@playwright/test";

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
const WEBHOOK_SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET ?? "e2e-razorpay-webhook-secret";
/** The stand-in key secret of `giftRazorpay` under the E2E fake. */
const KEY_SECRET = "e2e-razorpay-key-secret";
const PRICE = 85_000;
const [W1, W2, W3, W4] = ["e2ewish2", "e2ewish3", "e2ewish4", "e2ewish5"];

interface FakePayment {
  amount: number;
  id: string;
  order_id: string;
  status: string;
}
interface Basket {
  amount: number;
  basketId: string;
  orderId: string;
}

/** A synthetic donor; `receipt` asks for the 80G receipt. */
const basketBody = (wishes: string[], receipt = false) => ({
  address: {
    city: "Bengaluru",
    line1: "12 Sample Street",
    pincode: "560103",
    state: "Karnataka",
  },
  donor: {
    email: "kavya.example@example.com",
    name: "Kavya Example",
    phone: "9845012345",
  },
  fundraiser: null,
  message: "Enjoy your new bag!",
  messages: {},
  noticeVersion: "2026-12",
  receipt: receipt ? { pan: "ABCPE1234F" } : null,
  signOff: { kind: "first_name" },
  turnstileToken: "e2e",
  wishes,
});

test.describe("Gift a Smile checkout", () => {
  let release: (() => Promise<void>) | undefined;

  test.beforeAll(async ({ browser: _browser }, testInfo) => {
    if (testInfo.project.name !== "admin") {
      return;
    }
    // The other Gift a Smile files hold the lock for their whole run.
    testInfo.setTimeout(300_000);
    release = await lockGiftCampaign(testInfo.project.use.baseURL);
    await giftFixture("checkout");
  });

  test.afterAll(async () => {
    await release?.();
  });

  test("holds, pays, refunds a taken Wish and captures an authorised payment", async ({
    page,
    playwright,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "admin", "Runs once, as admin");
    test.slow();
    const fakeUrl = process.env.RAZORPAY_E2E_API_URL;
    if (!fakeUrl) {
      throw new Error("RAZORPAY_E2E_API_URL is required for the checkout spec");
    }
    const fake = fakeUrl.replace(/\/v1$/, "");
    // The website's visitor: no cookies.
    const donor = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: { cookies: [], origins: [] },
    });

    const start = (wishes: string[], receipt = false) =>
      donor.post(`${API}/baskets`, { data: basketBody(wishes, receipt) });
    const created = async (wishes: string[], receipt = false) => {
      const response = await start(wishes, receipt);
      expect(response.status()).toBe(201);
      return (await response.json()) as Basket;
    };
    const pay = async (
      orderId: string,
      status: "authorized" | "captured" = "captured"
    ) =>
      (await (
        await donor.post(`${fake}/__pay`, { data: { orderId, status } })
      ).json()) as FakePayment;
    const confirm = (
      basket: Basket,
      payment: FakePayment,
      signature?: string
    ) =>
      donor.post(`${API}/baskets/${basket.basketId}/confirm`, {
        data: {
          razorpay_order_id: basket.orderId,
          razorpay_payment_id: payment.id,
          razorpay_signature:
            signature ??
            createHmac("sha256", KEY_SECRET)
              .update(`${basket.orderId}|${payment.id}`)
              .digest("hex"),
        },
      });
    const webhook = (
      request: APIRequestContext,
      event: string,
      payment: FakePayment,
      secret = WEBHOOK_SECRET
    ) => {
      const body = JSON.stringify({
        contains: ["payment"],
        entity: "event",
        event,
        payload: { payment: { entity: payment } },
      });
      return request.post("/api/razorpay/webhook", {
        data: Buffer.from(body, "utf8"),
        headers: {
          "content-type": "application/json",
          "x-razorpay-event-id": `evt_${Date.now()}`,
          "x-razorpay-signature": createHmac("sha256", secret)
            .update(body)
            .digest("hex"),
        },
      });
    };
    const status = async () =>
      (await (await donor.get(`${API}/status`)).json()) as {
        funded: string[];
        unavailable: string[];
      };

    await test.step("an invalid Basket is refused field by field", async () => {
      const response = await donor.post(`${API}/baskets`, {
        data: {
          ...basketBody([W1]),
          donor: { email: "not-an-email", name: "=cmd", phone: "12" },
        },
      });
      expect(response.status()).toBe(422);
      const body = await response.json();
      expect(body.error).toBe("invalid");
      expect(Object.keys(body.fields).sort()).toEqual([
        "donor.email",
        "donor.name",
        "donor.phone",
      ]);
      // Every donation needs an address with PIN, 80G or not: without one
      // the gift counts as anonymous for tax and can't be receipted.
      const { address: _address, ...withoutAddress } = basketBody([W1]);
      const noAddress = await donor.post(`${API}/baskets`, {
        data: withoutAddress,
      });
      expect(noAddress.status()).toBe(422);
      expect(Object.keys((await noAddress.json()).fields)).toEqual(["address"]);
    });

    let first: Basket;
    await test.step("Pay holds the Wishes and creates one order", async () => {
      const response = await start([W1, W2], true);
      expect(response.status()).toBe(201);
      expect(response.headers()["set-cookie"]).toBeUndefined();
      const body = await response.json();
      expect(body).toEqual({
        amount: 2 * PRICE,
        basketId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        checkoutTimeoutSeconds: 480,
        currency: "INR",
        holdExpiresAt: expect.any(String),
        keyId: "rzp_test_e2e0000000000",
        orderId: expect.stringMatching(/^order_/),
      });
      first = body;
      // Razorpay learns our reference and nothing about the donor or Wishes.
      const order = await (
        await donor.get(`${fake}/__orders/${first.orderId}`)
      ).json();
      expect(order.amount).toBe(2 * PRICE);
      expect(order.receipt.length).toBeLessThanOrEqual(40);
      expect(order.notes).toEqual({ gift_basket: order.receipt });
      // The order states its own capture rule.
      expect(order.payment).toEqual({
        capture: "automatic",
        capture_options: {
          automatic_expiry_period: 12,
          manual_expiry_period: 7200,
          refund_speed: "normal",
        },
      });
      await expect
        .poll(async () => (await status()).unavailable.sort(), {
          timeout: 20_000,
        })
        .toEqual([W1, W2]);
    });

    await test.step("a Basket with a held Wish holds nothing", async () => {
      const response = await start([W2, W3]);
      expect(response.status()).toBe(409);
      expect(await response.json()).toEqual({
        error: "wishes_unavailable",
        unavailable: [W2],
      });
    });

    const stateOf = async (basketId: string) =>
      (await (await donor.get(`${API}/baskets/${basketId}`)).json()) as {
        funded: string[];
        status: string;
      };

    await test.step("release frees an unpaid Basket's Wishes", async () => {
      expect(await stateOf(first.basketId)).toMatchObject({ status: "open" });
      // The Item's price changes while the Wishes are Held: they keep the
      // price their donor saw, and take the new one when they are freed.
      await giftFixture("item-price", "90000");
      expect(
        (await donor.post(`${API}/baskets/${first.basketId}/release`)).status()
      ).toBe(204);
      expect(await stateOf(first.basketId)).toEqual({
        funded: [],
        receipt: false,
        refunded: [],
        status: "expired",
      });
      expect(
        (
          await donor.get(`${API}/baskets/00000000-0000-4000-8000-000000000000`)
        ).status()
      ).toBe(404);
      const priceOf = async (id: string) =>
        (
          (await (await donor.get(`${API}/feed`)).json()) as {
            wishes: { id: string; price: number }[];
          }
        ).wishes.find((wish) => wish.id === id)?.price;
      await expect.poll(() => priceOf(W1), { timeout: 30_000 }).toBe(900);
      await giftFixture("item-price", String(PRICE));
      await expect.poll(() => priceOf(W1), { timeout: 30_000 }).toBe(850);
    });

    await test.step("two donors pressing Pay at once: one gets the Wish", async () => {
      const answers = await Promise.all([start([W2]), start([W2])]);
      expect(answers.map((answer) => answer.status()).sort()).toEqual([
        201, 409,
      ]);
      const won = answers.find((answer) => answer.status() === 201);
      const basket = (await won?.json()) as Basket;
      await donor.post(`${API}/baskets/${basket.basketId}/release`);
      expect(await stateOf(basket.basketId)).toMatchObject({
        status: "expired",
      });
    });

    let paidOne: FakePayment;
    await test.step("a repeated Pay is one Basket, and release keeps a Basket being paid", async () => {
      // On the notice that covers WhatsApp, with WhatsApp ticked.
      const body = {
        ...basketBody([W1], true),
        clientKey: "0a0a0a0a-1111-4222-8333-444444444444",
        noticeVersion: "2026-12-12",
        whatsappOptIn: true,
      };
      const once = await donor.post(`${API}/baskets`, { data: body });
      expect(once.status()).toBe(201);
      const basket = (await once.json()) as Basket;
      // The same press of Pay, sent again: nothing more is held or ordered.
      const twice = await donor.post(`${API}/baskets`, { data: body });
      expect(twice.status()).toBe(201);
      expect(await twice.json()).toMatchObject({
        basketId: basket.basketId,
        orderId: basket.orderId,
      });
      // The key belongs to that press of Pay: other Wishes under it are refused.
      const other = await donor.post(`${API}/baskets`, {
        data: { ...body, wishes: [W2] },
      });
      expect(other.status()).toBe(409);
      expect(await other.json()).toEqual({ error: "client_key_reused" });

      const payment = await pay(basket.orderId);
      paidOne = payment;
      expect((await confirm(basket, payment, "0".repeat(64))).status()).toBe(
        400
      );
      // Nothing is funded on a bad signature, and with a payment at Razorpay
      // a release (the page was hidden mid-payment) frees nothing.
      expect(
        (await donor.post(`${API}/baskets/${basket.basketId}/release`)).status()
      ).toBe(204);
      expect(await stateOf(basket.basketId)).toMatchObject({ status: "open" });
      expect((await start([W1])).status()).toBe(409);
      // A delivery signed with another secret is refused and funds nothing.
      const forged = await webhook(
        donor,
        "payment.captured",
        {
          ...payment,
          ...{ created_at: Math.floor(Date.now() / 1000), currency: "INR" },
        } as FakePayment,
        "not-the-webhook-secret"
      );
      expect(forged.status()).toBeGreaterThanOrEqual(400);
      expect(forged.status()).toBeLessThan(500);
      expect(await stateOf(basket.basketId)).toMatchObject({ status: "open" });

      const paid = {
        funded: [W1],
        receipt: true,
        refunded: [],
        status: "paid",
      };
      const confirmed = await confirm(basket, payment);
      expect(confirmed.status()).toBe(200);
      expect(await confirmed.json()).toEqual(paid);
      // Safe to repeat, a release after payment frees nothing, and a page
      // that reloads reads the same result.
      expect(await (await confirm(basket, payment)).json()).toEqual(paid);
      await donor.post(`${API}/baskets/${basket.basketId}/release`);
      expect(await (await confirm(basket, payment)).json()).toEqual(paid);
      expect(await stateOf(basket.basketId)).toEqual(paid);
      // Pay pressed again after the payment: the page is told where it stands.
      const late = await donor.post(`${API}/baskets`, { data: body });
      expect(late.status()).toBe(409);
      expect(await late.json()).toEqual({
        basketId: basket.basketId,
        error: "basket_not_open",
        status: "paid",
      });
    });

    await test.step("the webhook hands the donor to the donation path", async () => {
      const response = await webhook(donor, "order.paid", {
        ...paidOne,
        status: "captured",
        ...{
          captured: true,
          created_at: Math.floor(Date.now() / 1000),
          currency: "INR",
        },
      } as FakePayment);
      expect(response.status()).toBe(200);
      await expect
        .poll(() => giftFixture("staged-payment", paidOne.id), {
          timeout: 20_000,
        })
        .toMatchObject({
          basket: expect.stringMatching(/^gas_/),
          email: "kavya.example@example.com",
          name: "Kavya Example",
          notice: "2026-12-12",
          pan: "ABCPE1234F",
          pincode: "560103",
        });
      // The import records the donor and the contribution; the donor's
      // record then holds the PAN, and the Basket's own copy is gone.
      await expect
        .poll(() => giftFixture("donation", paidOne.id), { timeout: 60_000 })
        .toEqual({
          basketKeepsTaxDetails: false,
          contributions: [
            { amountPaise: PRICE, donor: "Kavya Example", panLast4: "234F" },
          ],
        });
      // Razorpay sends no receipt for the dashboard's own order, so the
      // import queues the automatic one, and the existing issue step
      // receipts the gift with the 80G line from the PAN the donor gave.
      // Refunded in full before the cooling-off hour ends, it is not sent.
      expect(await giftFixture("receipt", paidOne.id)).toEqual({
        dashboardOrder: true,
        delivery: { afterRefund: "refunded", refundedBefore: false },
        issue: { eightyG: true, skipped: null },
        queued: [{ actorId: null }],
      });
    });

    let partlyRefunded: FakePayment;
    let paidPlain: FakePayment;
    await test.step("a Wish taken after the Hold lapsed is refunded", async () => {
      const slow = await created([W2, W3], true);
      await giftFixture("lapse-holds");
      // A new donor, so the import needs no reviewer: one without a PAN who
      // shares an existing donor's email waits for a decision.
      const plainBody = {
        ...basketBody([W3]),
        donor: {
          email: "ravi.example@example.com",
          name: "Ravi Example",
          phone: "9845012346",
        },
      };
      const placed = await donor.post(`${API}/baskets`, { data: plainBody });
      expect(placed.status()).toBe(201);
      const quick = (await placed.json()) as Basket;
      paidPlain = await pay(quick.orderId);
      // Every paid Basket is receipted now, 80G or not.
      expect(await (await confirm(quick, paidPlain)).json()).toMatchObject({
        funded: [W3],
        receipt: true,
        status: "paid",
      });
      // The first donor pays after all: W2 is still theirs, W3 is gone.
      const late = await pay(slow.orderId);
      const result = {
        funded: [W2],
        receipt: true,
        refunded: [W3],
        status: "partly_refunded",
      };
      expect(await (await confirm(slow, late)).json()).toEqual(result);
      const refundsOf = async () =>
        (await (
          await donor.get(`${fake}/__refunds?payment=${late.id}`)
        ).json()) as { amount: number }[];
      await expect
        .poll(refundsOf, { timeout: 60_000 })
        .toEqual([expect.objectContaining({ amount: PRICE })]);
      expect(await (await confirm(slow, late)).json()).toEqual(result);
      expect(await refundsOf()).toHaveLength(1);
      partlyRefunded = late;
    });

    await test.step("a donor who didn't ask for 80G is receipted without the line", async () => {
      const response = await webhook(donor, "order.paid", {
        ...paidPlain,
        status: "captured",
        ...{
          captured: true,
          created_at: Math.floor(Date.now() / 1000),
          currency: "INR",
        },
      } as FakePayment);
      expect(response.status()).toBe(200);
      // The address reaches the donation path; no PAN was asked for.
      await expect
        .poll(() => giftFixture("staged-payment", paidPlain.id), {
          timeout: 20_000,
        })
        .toMatchObject({ pan: null, pincode: "560103" });
      await expect
        .poll(() => giftFixture("donation", paidPlain.id), { timeout: 60_000 })
        .toEqual({
          basketKeepsTaxDetails: false,
          contributions: [
            { amountPaise: PRICE, donor: "Ravi Example", panLast4: null },
          ],
        });
      // The gift is marked as not for 80G, so the missing PAN doesn't block
      // the receipt: it is issued without the 80G line.
      expect(await giftFixture("receipt", paidPlain.id)).toMatchObject({
        dashboardOrder: true,
        issue: { eightyG: false, skipped: null },
        queued: [{ actorId: null }],
      });
    });

    await test.step("the confirmation goes on WhatsApp only to a donor who ticked it", async () => {
      // E2E has no Cloud API, so the donor who ticked it reaches the Cloud
      // API check and stops there; nothing goes through the gateway.
      await expect
        .poll(() => giftFixture("donor-messages", paidOne.id), {
          timeout: 30_000,
        })
        .toEqual([expect.stringMatching(/; whatsapp cloud_api_off$/)]);
      await expect
        .poll(() => giftFixture("donor-messages", partlyRefunded.id), {
          timeout: 30_000,
        })
        .toEqual([expect.stringMatching(/; whatsapp not_opted_in$/)]);
    });

    await test.step("an authorised payment is captured in full, then funded", async () => {
      const basket = await created([W4]);
      const payment = await pay(basket.orderId, "authorized");
      expect(
        (
          await webhook(donor, "payment.authorized", {
            ...payment,
            ...{
              captured: false,
              created_at: Math.floor(Date.now() / 1000),
              currency: "INR",
            },
          } as FakePayment)
        ).status()
      ).toBe(200);
      expect(await (await confirm(basket, payment)).json()).toMatchObject({
        funded: [W4],
        status: "paid",
      });
      const captured = await (
        await donor.get(`${fakeUrl}/payments/${payment.id}`)
      ).json();
      expect(captured.status).toBe("captured");
    });

    await test.step("funded Wishes cannot be held, and a closed wishlist takes no Basket", async () => {
      const taken = await start([W1]);
      expect(taken.status()).toBe(409);
      await expect
        .poll(async () => (await status()).funded.sort(), { timeout: 20_000 })
        .toEqual([W1, W2, W3, W4]);
      await giftFixture("close");
      const closed = await start([W1]);
      expect(closed.status()).toBe(403);
      expect(await closed.json()).toEqual({ error: "closed" });
    });
    await donor.dispose();

    await test.step("the coordinator sees every Wish funded", async () => {
      await page.goto("/gift-a-smile/wishes");
      await expect(page.getByText("Checkoutchild0 Synthetic")).toBeVisible();
      await expect(page.getByText("Funded", { exact: true })).toHaveCount(4);
    });
  });
});
