import { addDays, format } from "date-fns";

import { expect, test } from "../../fixtures/test";

test.describe("Data requests (super admin)", () => {
  test("logs an emailed request and records the answer", async ({ page }) => {
    const name = `Rights Requester ${Date.now()}`;
    await page.goto("/data-requests");
    await expect(
      page.getByRole("heading", { level: 1, name: "Data requests" })
    ).toBeVisible();

    await page.getByRole("button", { name: "Log a request" }).click();
    const dialog = page.getByRole("dialog", { name: "Log a request" });
    await dialog.getByRole("textbox", { name: "Their name" }).fill(name);
    await dialog
      .getByRole("textbox", { name: "Email or phone" })
      .fill("requester@example.com");
    await dialog.getByRole("combobox", { name: "What they asked for" }).click();
    await page
      .getByRole("option", { exact: true, name: "Delete their data" })
      .click();
    await dialog
      .getByRole("textbox", { name: "What they said" })
      .fill("Please delete my volunteer account.");
    await dialog.getByRole("button", { name: "Log request" }).click();
    await expect(dialog).toBeHidden();

    // Open, and due 30 days after it came in today.
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toContainText("Delete their data");
    await expect(row).toContainText(
      `Due ${format(addDays(new Date(), 30), "d MMM yyyy")}`
    );

    await row.click();
    const sheet = page.getByRole("dialog").filter({ hasText: name });
    await expect(sheet).toContainText("Please delete my volunteer account.");
    await sheet.getByRole("combobox", { name: "Outcome" }).click();
    await page.getByRole("option", { exact: true, name: "Done" }).click();
    await sheet
      .getByRole("textbox", { name: "What we did" })
      .fill("Deleted the account and confirmed by email.");
    await sheet.getByRole("button", { name: "Record answer" }).click();

    await expect(sheet).toContainText(
      "Deleted the account and confirmed by email."
    );
    await expect(
      sheet.getByRole("button", { name: "Record answer" })
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(row).toContainText("Done");
    await expect(row).not.toContainText("Due ");
  });
});
