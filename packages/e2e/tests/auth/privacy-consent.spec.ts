// @e2e-areas settings
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

const execFileAsync = promisify(execFile);
const helperPath = path.resolve(
  import.meta.dirname,
  "../../helpers/consent-user.ts"
);

async function fixture<T>(action: "cleanup" | "consents" | "setup") {
  const { stdout } = await execFileAsync("bun", ["run", helperPath, action], {
    env: process.env,
  });
  return JSON.parse(stdout.trim()) as T;
}

const answer = (granted: boolean) => ({
  granted,
  noticeVersion: expect.any(String),
});

test("a volunteer with no consent on file answers the notice, then changes a choice in Settings", async ({
  page,
}, testInfo) => {
  const volunteer = await fixture<{ email: string; password: string }>("setup");
  try {
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: volunteer,
      // Its own address, so the sign-in rate limit never sees other specs.
      headers: { "x-forwarded-for": "192.0.2.219" },
    });
    expect(signIn.ok()).toBe(true);

    // The layout sends them to the notice before any page.
    await page.goto("/teams");
    await expect(page).toHaveURL(/\/privacy-consent\?redirect=%2Fteams/);
    await expect(
      page.getByRole("heading", { name: "How Proud Indian uses your data" })
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "privacy policy" })
    ).toHaveAttribute("href", "https://proudindian.ngo/privacy/");

    // Nothing is answered for them: each optional purpose needs a choice.
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Choose yes or no")).toHaveCount(3);
    await expect(
      page.getByText("Agree to keep using the dashboard")
    ).toBeVisible();

    await page.getByRole("switch", { name: "I'm 18 or older" }).click();
    await page
      .getByRole("switch", { name: /I agree to Proud Indian using my details/ })
      .click();
    const choose = async (label: string, value: "Yes" | "No") => {
      await page.getByRole("combobox", { name: label }).click();
      await page.getByRole("option", { exact: true, name: value }).click();
    };
    await choose("Add me to WhatsApp groups", "Yes");
    await choose("Help improve the dashboard", "No");
    await choose("Use photos of me", "No");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/teams$/, { timeout: 20_000 });

    const agreed = await fixture("consents");
    expect(agreed).toEqual({
      account: answer(true),
      age_18_plus: answer(true),
      analytics: answer(false),
      photos: answer(false),
      whatsapp_groups: answer(true),
    });

    // Withdrawing takes one switch in Settings.
    await page.goto("/settings/privacy");
    const whatsapp = page.getByRole("switch", {
      name: "Add me to WhatsApp groups",
    });
    await expect(whatsapp).toBeChecked();
    await expect(
      page.getByRole("switch", { name: "Help improve the dashboard" })
    ).not.toBeChecked();
    await whatsapp.click();
    await expect(page.getByText("Your choice is saved")).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("switch", { name: "Add me to WhatsApp groups" })
    ).not.toBeChecked();

    const withdrawn = await fixture("consents");
    expect(withdrawn).toMatchObject({ whatsapp_groups: answer(false) });
    await testInfo.attach("consents.json", {
      body: JSON.stringify({ agreed, withdrawn }, null, 2),
      contentType: "application/json",
    });
  } finally {
    await fixture("cleanup");
  }
});
