import { execFile } from "node:child_process";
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
const ORGANISER = "csr.sample@example.com";
/** A synthetic image standing in for the company's logo. */
const LOGO = path.resolve(
  import.meta.dirname,
  "../../fixtures/images/payment-screenshot.png"
);

test.describe("Gift a Smile company Blocks", () => {
  let release: (() => Promise<void>) | undefined;

  test.beforeAll(async ({ browser: _browser }, testInfo) => {
    if (testInfo.project.name !== "finance_admin") {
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

  test("a commitment holds Wishes, a transfer funds them, an unpaid Block is Covered", async ({
    page,
    playwright,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "finance_admin",
      "Runs once, as finance: the transfer needs finance.manage"
    );
    test.slow();
    const visitor = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: { cookies: [], origins: [] },
    });
    const status = async () =>
      (await (await visitor.get(`${API}/status`)).json()) as {
        funded: string[];
        unavailable: string[];
      };
    const blocks = page.getByTestId("gift-block");
    const sample = blocks.filter({ hasText: "Sample Ltd" });
    const addCompany = async (
      company: string,
      wishes: string,
      neighbourhood: string
    ) => {
      await page.getByRole("button", { name: "Add company" }).click();
      const dialog = page.getByRole("dialog", { name: "Add company" });
      await dialog.getByLabel("Company").fill(company);
      await dialog.getByLabel("Wishes").fill(wishes);
      await dialog.getByLabel("Neighbourhood").fill(neighbourhood);
      await dialog.getByLabel("Commitment date").fill("2026-12-01");
      await dialog
        .getByLabel("Commitment reference")
        .fill("Email from the CSR head, 1 Dec");
      await dialog.getByRole("button", { name: "Assign Block" }).click();
      return dialog;
    };

    await test.step("a Block takes only Wishes that are Available", async () => {
      await page.goto("/gift-a-smile/companies");
      await expect(
        page.getByText("No company has taken a Block yet.")
      ).toBeVisible();
      const dialog = await addCompany("Sample Ltd", "5", "");
      await expect(page.getByText("Only 4 Wishes are Available")).toBeVisible();
      await dialog.getByLabel("Wishes").fill("2");
      await dialog.getByLabel("Neighbourhood").fill("Bellandur, Bengaluru");
      await dialog.getByRole("button", { name: "Assign Block" }).click();
      await expect(sample).toContainText("2 Wishes · ₹1,700.00");
      await expect(sample).toContainText("Awaiting transfer");
      // Held for the company: no donor can pick them.
      await expect
        .poll(async () => (await status()).unavailable.sort(), {
          timeout: 20_000,
        })
        .toEqual(["e2eful01", "e2eful02"]);
    });

    await test.step("the company greeting prints only once approved", async () => {
      await sample.getByRole("button", { name: "Greeting" }).click();
      const dialog = page.getByRole("dialog", {
        name: "Greeting from Sample Ltd",
      });
      await dialog
        .getByLabel("Greeting")
        .fill("With love from everyone at Sample Ltd.");
      await dialog.getByRole("button", { name: "Save greeting" }).click();
      await expect(sample).toContainText("Greeting not approved");
      await sample.getByRole("button", { name: "Approve greeting" }).click();
      await expect(sample).toContainText("Greeting approved");
    });

    await test.step("finance records the transfer and the Wishes are Funded", async () => {
      await addCompany("Late Corp", "1", "Whitefield, Bengaluru");
      await expect(blocks).toHaveCount(2);
      await sample.getByRole("button", { name: "Record transfer" }).click();
      const dialog = page.getByRole("dialog", { name: "Record bank transfer" });
      await dialog.getByLabel("Bank reference").fill("UTR000SAMPLE123");
      await dialog.getByLabel("Received on").fill("2026-12-05");
      await dialog.getByLabel("Company PAN").fill("AAACS1234K");
      await dialog.getByRole("button", { name: "Record transfer" }).click();
      await expect(sample).toContainText("Paid");
      await expect
        .poll(async () => (await status()).funded.sort(), { timeout: 20_000 })
        .toEqual(["e2eful01", "e2eful02"]);
      // The PAN shows masked; the full value takes a reveal, which is audited.
      await expect(sample).toContainText("PAN ••••••234K");
      await expect(sample).not.toContainText("AAACS1234K");
      await sample.getByRole("button", { name: "Show PAN" }).click();
      await expect(sample).toContainText("PAN AAACS1234K");
    });

    await test.step("a company that withdraws gives its Wish back to donors", async () => {
      const late = blocks.filter({ hasText: "Late Corp" });
      await expect
        .poll(async () => (await status()).unavailable, { timeout: 20_000 })
        .toEqual(["e2eful04"]);
      await late.getByRole("button", { name: "Cancel Block" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Cancel Block" })
        .click();
      await expect(late).toContainText("Cancelled");
      await expect(late).toContainText("0 Wishes");
      await expect
        .poll(async () => (await status()).unavailable, { timeout: 20_000 })
        .toEqual([]);
      // A paid Block cannot be cancelled.
      await expect(
        sample.getByRole("button", { name: "Cancel Block" })
      ).toHaveCount(0);
      await addCompany("Slow Corp", "1", "Whitefield, Bengaluru");
      await expect(blocks).toHaveCount(3);
    });

    await test.step("the export lists the Block without a child's name", async () => {
      const href = await sample
        .locator("a", { hasText: "Export" })
        .getAttribute("href");
      const csv = await page.request.get(href ?? "");
      expect(csv.status()).toBe(200);
      expect(csv.headers()["content-type"]).toContain("text/csv");
      const text = await csv.text();
      expect(text).toContain(
        'e2eful01,8,"Bellandur, Bengaluru",School bag,850.00,funded'
      );
      expect(text).not.toContain("Giftchild");
      expect((await visitor.get(href ?? "")).status()).toBe(401);
    });

    await test.step("the company's Fundraiser shows its name, logo and Block", async () => {
      const created = await visitor.post(`${API}/fundraisers`, {
        data: {
          email: ORGANISER,
          goal: 10,
          name: "Asha Organiser",
          phone: "9845012345",
          story: "Our team is gifting Wishes this winter. Join us.",
          title: "Sample Ltd gives",
          turnstileToken: "e2e",
        },
      });
      expect(created.status()).toBe(202);
      const made = await giftFixture<{ slug: string; token: string }>(
        "fundraiser",
        ORGANISER
      );
      await visitor.get(`${API}/fundraisers/manage/${made.token}`);
      await page.goto("/gift-a-smile/fundraisers");
      await page.getByRole("button", { name: "Approve" }).click();
      await expect(page.getByTestId("gift-fundraiser")).toContainText("Live");
      await page.goto("/gift-a-smile/companies");
      await sample.getByRole("button", { name: "Fundraiser" }).click();
      const dialog = page.getByRole("dialog", { name: "Company Fundraiser" });
      await dialog.getByLabel("Fundraiser link name").fill(made.slug);
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(sample).toContainText(`Fundraiser ${made.slug}`);
      await sample.getByRole("button", { name: "Logo" }).click();
      const upload = page.getByRole("dialog", { name: "Logo of Sample Ltd" });
      await upload.getByLabel("Image").setInputFiles(LOGO);
      await upload.getByRole("button", { name: "Upload logo" }).click();
      await expect(
        sample.getByRole("img", { name: "Sample Ltd logo" })
      ).toBeVisible();
      const fundraiser = await (
        await visitor.get(`${API}/fundraisers/${made.slug}`)
      ).json();
      expect(fundraiser).toMatchObject({
        company: {
          logoUrl: expect.stringMatching(
            /\/api\/gift-a-smile\/logos\/[0-9a-f-]{36}\?v=[0-9a-f-]{36}$/
          ),
          name: "Sample Ltd",
        },
        contributors: [{ name: "Sample Ltd", wishes: 2 }],
        funded: 2,
      });
      // Served from the dashboard's origin to anyone, as uploaded.
      const logo = await visitor.get(fundraiser.company.logoUrl);
      expect(logo.status()).toBe(200);
      expect(logo.headers()["content-type"]).toBe("image/png");
      expect(Buffer.compare(await logo.body(), await readFile(LOGO))).toBe(0);
    });

    await test.step("at close the unpaid Block's Wish is Covered", async () => {
      await page.goto("/gift-a-smile");
      await page.getByRole("button", { name: "Close wishlist" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Close wishlist" })
        .click();
      await expect(page.getByText("Wishlist closed")).toBeVisible();
      await page.goto("/gift-a-smile/companies");
      const slow = blocks.filter({ hasText: "Slow Corp" });
      await expect(slow).toContainText("0 Wishes");
      await expect(
        slow.getByRole("button", { name: "Record transfer" })
      ).toHaveCount(0);
      await expect(sample).toContainText("2 Wishes");
    });

    await test.step("a company's gift that is unticked is Funded again, not Covered", async () => {
      await page.goto("/gift-a-smile/buying");
      const bags = page
        .getByTestId("gift-buying-group")
        .filter({ hasText: "Bellandur" })
        .filter({ hasText: "School bag" });
      await bags.getByRole("button", { name: "Mark 2 bought" }).click();
      await expect(bags).toContainText("0 to buy · 2 bought");
      await bags.getByText("Children (2)").click();
      await bags
        .getByRole("listitem")
        .filter({ hasText: "Giftchild1" })
        .getByRole("button", { name: "Untick" })
        .click();
      await expect(bags).toContainText("1 to buy · 1 bought");
      await page.goto("/gift-a-smile/wishes");
      await expect(
        page.getByRole("row").filter({ hasText: "Giftchild1" })
      ).toContainText("Funded");
    });
    await visitor.dispose();
  });
});
