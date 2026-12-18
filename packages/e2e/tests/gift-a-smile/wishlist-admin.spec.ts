import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { request as playwrightRequest } from "@playwright/test";

import { expect, test } from "../../fixtures/test";
import { clickUntilDialogCloses } from "../../helpers/dialog-submit";
import { lockGiftCampaign } from "../../helpers/gift-a-smile-lock";
import { ListPage } from "../../pages/list-page";

const execFileAsync = promisify(execFile);

async function resetGiftASmile() {
  await execFileAsync(
    "bun",
    [
      "run",
      path.resolve(import.meta.dirname, "../../helpers/gift-a-smile.ts"),
      "reset",
    ],
    { env: process.env }
  );
}

// Synthetic children. Three clean rows (one with Class blank), an age worth a look that still
// imports, and three rows the import must skip.
const SHEET = [
  "Child name,First name,Age,Neighbourhood,Centre,Gender,Class,Item",
  'Asha Example,,7,"Bellandur, Bengaluru",Test Centre A,Girl,2,Badminton set',
  'Ravi Sample,,9,"HSR Layout, Bengaluru",Test Centre B,Boy,4,School bag',
  'Meena Placeholder,,11,"Bellandur, Bengaluru",Test Centre A,Girl,,School bag',
  'Dev Fixture,,19,"HSR Layout, Bengaluru",Test Centre B,Boy,12,Badminton set',
  'Bina Mock,,8,"Bellandur, Bengaluru",Test Centre A,Girl,3,Drone',
  'asha  EXAMPLE,,7,"Bellandur, Bengaluru",test centre a,Girl,2,Badminton set',
  'Chitra Dummy,,10,"Bellandur, Bengaluru",,Girl,5,School bag',
  // Another Ravi at the same centre: a namesake, not the same child.
  'Ravi Sample,,6,"HSR Layout, Bengaluru",Test Centre B,Boy,1,Badminton set',
].join("\n");

test.describe("Gift a Smile wishlist (coordinator)", () => {
  let release: (() => Promise<void>) | undefined;

  test.beforeAll(async ({ browser: _browser }, testInfo) => {
    if (testInfo.project.name !== "admin") {
      return;
    }
    // The other Gift a Smile files hold the lock for their whole run.
    testInfo.setTimeout(300_000);
    release = await lockGiftCampaign(testInfo.project.use.baseURL);
    await resetGiftASmile();
  });

  test.afterAll(async () => {
    await release?.();
  });

  test("runs a season from the Campaign to the Wishes", async ({
    context,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "admin", "Coordinator test");
    test.slow();
    const list = new ListPage(page);

    await test.step("create the Campaign", async () => {
      await page.goto("/gift-a-smile");
      await expect(page.getByText("No Campaign yet")).toBeVisible();
      await page.getByRole("button", { name: "New Campaign" }).click();
      const dialog = page.getByRole("dialog", { name: "New Campaign" });
      await dialog.getByLabel("Title").fill("Gift a Smile E2E");
      await dialog.getByLabel("Short name").fill("e2e-season");
      await dialog.getByLabel("Wishlist opens").fill("2099-02-01T09:00");
      // Closing before opening is refused in the form.
      await dialog.getByLabel("Wishlist closes").fill("2099-01-01T09:00");
      await dialog.getByRole("button", { name: "Create Campaign" }).click();
      await expect(
        dialog.getByText("The wishlist must close after it opens")
      ).toBeVisible();
      await dialog.getByLabel("Wishlist closes").fill("2099-02-22T21:00");
      await clickUntilDialogCloses(dialog, "Create Campaign");
      await expect(
        page.getByRole("heading", { name: "Gift a Smile E2E" })
      ).toBeVisible();
      await expect(page.getByText("Draft", { exact: true })).toBeVisible();
    });

    await test.step("list the Items", async () => {
      for (const [name, price] of [
        ["Badminton set", "600"],
        ["School bag", "850"],
      ]) {
        await page.getByRole("button", { name: "Add Item" }).click();
        const dialog = page.getByRole("dialog", { name: "Add Item" });
        await dialog.getByLabel("Item").fill(name ?? "");
        await dialog.getByLabel("Price (₹)").fill(price ?? "");
        await clickUntilDialogCloses(dialog, "Add Item");
        await expect(
          page.getByRole("listitem").filter({ hasText: name })
        ).toBeVisible();
      }
      await expect(
        page.getByRole("listitem").filter({ hasText: "School bag" })
      ).toContainText("₹850.00");
    });

    await test.step("preview the sheet without saving anything", async () => {
      await page.goto("/gift-a-smile/import");
      await page.getByTestId("import-file-input").setInputFiles({
        buffer: Buffer.from(SHEET),
        mimeType: "text/csv",
        name: "wishes.csv",
      });
      const chip = (label: string) =>
        page.locator('[data-slot="stat-chip"]').filter({ hasText: label });
      await expect(chip("Will import")).toContainText("5");
      await expect(chip("Will be skipped")).toContainText("3");
      await expect(chip("Flagged")).toContainText("5");
      const flagged = page.getByRole("region", { name: "Flagged rows" });
      await expect(
        flagged.getByRole("listitem").filter({ hasText: "Bina Mock" })
      ).toContainText("Item is not on the Campaign's Item list");
      await expect(
        flagged.getByRole("listitem").filter({ hasText: "Dev Fixture" })
      ).toContainText("still imports");
      await expect(
        flagged.getByRole("listitem").filter({ hasText: "Row 7" })
      ).toContainText("Same child and Item as another row");
      const namesake = flagged
        .getByRole("listitem")
        .filter({ hasText: "Row 9" });
      await expect(namesake).toContainText("Same name and centre");
      await expect(namesake).toContainText("still imports");
      await expect(
        flagged.getByRole("listitem").filter({ hasText: "Chitra Dummy" })
      ).toContainText("Centre is missing");

      // The preview saved nothing: the Wishes page is still empty.
      const other = await context.newPage();
      await other.goto("/gift-a-smile/wishes");
      await expect(other.getByText("No Wishes yet.")).toBeVisible();
      await other.close();
    });

    let wishesRequest: null | {
      body: Buffer | null;
      headers: Record<string, string>;
      url: string;
    } = null;
    await test.step("confirm the import", async () => {
      page.on("response", async (response) => {
        if (!response.url().includes("/_serverFn/")) {
          return;
        }
        const body = await response.text().catch(() => "");
        if (body.includes("Meena Placeholder")) {
          const headers = await response.request().allHeaders();
          delete headers.cookie;
          delete headers["content-length"];
          wishesRequest = {
            body: response.request().postDataBuffer(),
            headers,
            url: response.url(),
          };
        }
      });
      await page.getByRole("button", { name: "Import 5 Wishes" }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toContainText("3 flagged rows are skipped");
      await confirm.getByRole("button", { name: "Import 5 Wishes" }).click();
      await page.waitForURL("**/gift-a-smile/wishes");
      await expect(
        page.getByRole("row").filter({ hasText: "Asha" })
      ).toHaveCount(1);
      await expect(
        page.getByRole("row").filter({ hasText: "Ravi Sample" })
      ).toHaveCount(2);
      await expect(
        page.getByRole("row").filter({ hasText: "Dev Fixture" })
      ).toBeVisible();
      // Skipped rows never became Wishes.
      await expect(
        page.getByRole("row").filter({ hasText: "Bina Mock" })
      ).toHaveCount(0);
      await expect(
        page.getByRole("row").filter({ hasText: "Chitra Dummy" })
      ).toHaveCount(0);
    });

    await test.step("a volunteer replaying the read is refused", async () => {
      await expect.poll(() => wishesRequest).not.toBeNull();
      const volunteer = await playwrightRequest.newContext({
        baseURL: testInfo.project.use.baseURL as string,
        storageState: path.resolve(
          import.meta.dirname,
          "../../.auth/volunteer.json"
        ),
      });
      try {
        const replay = await volunteer.fetch(wishesRequest!.url, {
          data: wishesRequest!.body ?? undefined,
          headers: wishesRequest!.headers,
          method: "POST",
        });
        const body = await replay.text();
        expect(body).toContain("Forbidden");
        expect(body).not.toContain("Meena Placeholder");
      } finally {
        await volunteer.dispose();
      }
    });

    await test.step("correct a Wish's Item", async () => {
      const row = page.getByRole("row").filter({ hasText: "Asha Example" });
      await expect(row).toContainText("₹600.00");
      await list.openRowActionAndClick(row, "Correct");
      const dialog = page.getByRole("dialog", { name: "Correct Wish" });
      await expect(dialog.getByLabel("Child name")).toHaveValue("Asha Example");
      await dialog.getByLabel("Item").click();
      await page.getByRole("option", { name: /School bag/ }).click();
      await clickUntilDialogCloses(dialog, "Save Wish");
      await expect(row).toContainText("School bag");
      await expect(row).toContainText("₹850.00");
    });

    await test.step("add a twin by hand once the form is told it is another child", async () => {
      await page.getByRole("button", { name: "Add Wish" }).click();
      const dialog = page.getByRole("dialog", { name: "Add Wish" });
      await dialog.getByLabel("Child name").fill("ravi sample");
      await dialog.getByLabel("First name").fill("Ravi");
      await dialog.getByLabel("Age").fill("9");
      await dialog.getByLabel("Gender").fill("Boy");
      await dialog.getByLabel("Class").fill("4");
      await dialog.getByLabel("Centre").fill("Test Centre B");
      await dialog.getByLabel("Neighbourhood").fill("HSR Layout, Bengaluru");
      await dialog.getByLabel("Item").click();
      await page.getByRole("option", { name: /School bag/ }).click();
      // Identical to the imported Ravi, so the form asks first.
      await dialog.getByRole("button", { name: "Add Wish" }).click();
      await expect(
        page.getByText("A Wish with this name, centre, class").first()
      ).toBeVisible();
      await dialog
        .getByRole("switch", {
          name: "This is a different child, for example a twin",
        })
        .click();
      await clickUntilDialogCloses(dialog, "Add Wish");
      await expect(
        page.getByRole("row").filter({ hasText: /ravi sample/i })
      ).toHaveCount(3);
    });

    await test.step("withdraw a Wish", async () => {
      const row = page.getByRole("row").filter({ hasText: "Dev Fixture" });
      await list.openRowActionAndClick(row, "Withdraw");
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Withdraw Wish" })
        .click();
      await expect(row).toContainText("Withdrawn");
    });

    await test.step("open the wishlist, which ends the import", async () => {
      await page.goto("/gift-a-smile");
      const chip = (label: string) =>
        page.locator('[data-slot="stat-chip"]').filter({ hasText: label });
      // Six Wishes were made and one withdrawn.
      await expect(chip("Wishes")).toContainText("5");
      await page.getByRole("button", { name: "Open wishlist" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Open wishlist" })
        .click();
      // Opened ahead of its opening time, so it waits for the date.
      await expect(page.getByText("Opens on its date")).toBeVisible();
      await page.reload();
      await expect(page.getByText("Opens on its date")).toBeVisible();
      await page.goto("/gift-a-smile/import");
      await expect(
        page.getByText("The sheet is imported before the wishlist opens")
      ).toBeVisible();
      await expect(page.getByTestId("import-file-input")).toHaveCount(0);
    });
  });
});
