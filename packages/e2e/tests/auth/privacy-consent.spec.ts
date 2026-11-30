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
  const { groupJid, phone, ...volunteer } = await fixture<{
    email: string;
    groupJid: string;
    password: string;
    phone: string;
  }>("setup");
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
    await page.getByRole("button", { name: "How we use your details" }).click();
    await expect(
      page.getByRole("link", { name: "privacy policy" })
    ).toHaveAttribute("href", "https://proudindian.ngo/privacy/");
    await expect(
      page.getByText(/By agreeing, you confirm you're 18 or older/)
    ).toBeVisible();

    // Nothing is answered for them: WhatsApp groups needs a choice. Analytics
    // and photos aren't asked here.
    const agree = page.getByRole("button", { name: "Agree and continue" });
    await agree.click();
    await expect(page.getByText("Choose yes or no")).toHaveCount(1);
    await expect(page.getByRole("combobox")).toHaveCount(1);

    await page
      .getByRole("combobox", { name: "Add me to WhatsApp groups" })
      .click();
    await page.getByRole("option", { exact: true, name: "Yes" }).click();
    await agree.click();
    await expect(page).toHaveURL(/\/teams$/, { timeout: 20_000 });

    // Agreeing records the account consent and the 18+ declaration.
    const agreed = await fixture("consents");
    expect(agreed).toEqual({
      account: answer(true),
      age_18_plus: answer(true),
      whatsapp_groups: answer(true),
    });

    // Analytics is asked once, on the dashboard, until it is answered.
    const question = page.getByRole("complementary", {
      name: "Usage statistics",
    });
    await expect(question).toBeVisible();
    await question.getByRole("button", { name: "Don't share" }).click();
    await expect(question).toBeHidden();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible();
    await expect(question).toBeHidden();
    expect(await fixture("consents")).toMatchObject({
      analytics: answer(false),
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

    // Withdrawing takes them out of their team's WhatsApp group.
    // run-e2e.sh points the app at the fake GoWA (fake-gowa.ts).
    const gateway = process.env.WHATSAPP_API_URL;
    if (!gateway) {
      throw new Error("WHATSAPP_API_URL is required");
    }
    let removed: string[] = [];
    await expect
      .poll(
        async () => {
          removed = await (
            await fetch(`${gateway}/__removals?group=${groupJid}`)
          ).json();
          return removed;
        },
        { timeout: 20_000 }
      )
      .toContain(phone.replace("+", ""));
    await testInfo.attach("consents.json", {
      body: JSON.stringify({ agreed, removed, withdrawn }, null, 2),
      contentType: "application/json",
    });
  } finally {
    await fixture("cleanup");
  }
});
