import { readFile } from "node:fs/promises";

import type { Page } from "@playwright/test";

import { expect, test } from "../../fixtures/test";

async function downloadedNominee(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download my data" }).click(),
  ]);
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  return data.nominee;
}

test.describe("Nominee (volunteer)", () => {
  test("names a nominee, sees it in their data, then removes it", async ({
    page,
  }) => {
    await page.goto("/settings/privacy");
    const name = page.getByRole("textbox", { name: "Their name" });
    await name.fill("Meera Nominee");
    await page
      .getByRole("textbox", { name: "Email or phone" })
      .fill("meera@example.com");
    await page.getByRole("textbox", { name: "Relationship" }).fill("Sister");
    await page.getByRole("button", { name: "Save nominee" }).click();
    await expect(
      page.getByRole("button", { name: "Update nominee" })
    ).toBeVisible();

    // It survives a reload and is part of the person's own data.
    await page.reload();
    await expect(name).toHaveValue("Meera Nominee");
    expect(await downloadedNominee(page)).toEqual({
      contact: "meera@example.com",
      name: "Meera Nominee",
      relationship: "Sister",
    });

    await page.getByRole("button", { name: "Remove nominee" }).click();
    await expect(
      page.getByRole("button", { name: "Save nominee" })
    ).toBeVisible();
    await expect(name).toHaveValue("");
    await page.reload();
    await expect(name).toHaveValue("");
    expect(await downloadedNominee(page)).toBeNull();
  });
});
