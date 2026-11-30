import { expect, test, waitForZeroReady } from "../../fixtures/test";

test.describe("Create user unhappy paths (admin)", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "super_admin", "Admin-only test");

    await page.goto("/users");
    await waitForZeroReady(page);
    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
  });

  test("duplicate email is rejected when creating a user", async ({
    page,
    volunteerEmail,
  }) => {
    // Open create user dialog
    await page.getByRole("button", { name: "Add user" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: /Add User|Create user/i })
    ).toBeVisible();

    // Fill in the volunteer's existing email
    await dialog
      .getByRole("textbox", { exact: true, name: "Name" })
      .fill("Duplicate User");
    await dialog.getByRole("textbox", { name: "Email" }).fill(volunteerEmail);
    await dialog
      .getByRole("textbox", { name: "Password" })
      .fill("Password123!");
    await dialog.getByRole("combobox", { name: "Role" }).click();
    await page
      .getByRole("option", { name: /volunteer/i })
      .first()
      .click();

    // Submit
    await dialog
      .getByRole("button", { name: /Create|Add/i })
      .first()
      .click();

    // The server refuses the address, and the dialog stays open.
    await expect(
      page.locator("[data-sonner-toast]").getByText(/already exists/i)
    ).toBeVisible({ timeout: 10_000 });
    await expect(dialog).toBeVisible();
  });
});
