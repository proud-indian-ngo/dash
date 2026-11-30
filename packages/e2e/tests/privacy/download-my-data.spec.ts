import { readFile } from "node:fs/promises";

import type { Page } from "@playwright/test";

import { expect, test } from "../../fixtures/test";

async function downloadMyData(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download my data" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^proud-indian-my-data-\d{4}-\d{2}-\d{2}\.json$/
  );
  const file = await download.path();
  return JSON.parse(await readFile(file, "utf8"));
}

test.describe("Download my data (volunteer)", () => {
  test("downloads the volunteer's own data and logs the request", async ({
    page,
  }) => {
    await page.goto("/settings/privacy");
    const first = await downloadMyData(page);

    expect(first.profile.email).toBe(process.env.VOLUNTEER_EMAIL);
    expect(first.about.contact.email).toBe("connect@proudindian.ngo");
    expect(first.about.sharedWith.length).toBeGreaterThan(0);
    // Seeded volunteers have agreed to the notice in force.
    expect(first.consents).toContainEqual(
      expect.objectContaining({ granted: true, purpose: "account" })
    );
    // Secrets and staff fields stay out.
    const text = JSON.stringify(first);
    expect(text).not.toMatch(/"(password|token|reviewedBy|outcome)"/);
    for (const account of first.bankAccounts) {
      expect(account.accountNumber ?? "ending ").toMatch(/^ending /);
    }

    // The first download is logged as an answered access request.
    const second = await downloadMyData(page);
    expect(second.dataRequests.length).toBe(first.dataRequests.length + 1);
    expect(second.dataRequests.at(-1)).toMatchObject({
      kind: "access",
      status: "done",
    });
    await expect(
      page.getByRole("button", { name: "Download my data" })
    ).toBeEnabled();
  });
});
