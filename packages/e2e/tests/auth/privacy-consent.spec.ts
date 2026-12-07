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

/**
 * `prompt`: no consent on file, in the orientation group; `expired-ban`: agreed, ban already expired;
 * `photos`: agreed but never asked about photos, on an event;
 * `old-analytics`: agreed to everything before the analytics wording changed.
 */
async function fixture<T>(
  action: "banned" | "cleanup" | "consents" | "default-group-jobs" | "setup",
  volunteer: "expired-ban" | "old-analytics" | "photos" | "prompt"
) {
  const { stdout } = await execFileAsync(
    "bun",
    ["run", helperPath, action, volunteer],
    { env: process.env }
  );
  return JSON.parse(stdout.trim()) as T;
}

interface Volunteer {
  email: string;
  eventId?: string;
  groupJid: string;
  orientationJid?: string;
  password: string;
  phone: string;
}

/** What the fake GoWA (fake-gowa.ts, where run-e2e.sh points the app) did to a group. */
async function gowa(list: "adds" | "removals", groupJid: string) {
  const gateway = process.env.WHATSAPP_API_URL;
  if (!gateway) {
    throw new Error("WHATSAPP_API_URL is required");
  }
  const response = await fetch(`${gateway}/__${list}?group=${groupJid}`);
  return (await response.json()) as string[];
}

const answer = (granted: boolean) => ({
  granted,
  noticeVersion: expect.any(String),
});

test("a volunteer with no consent on file answers the notice, then changes a choice in Settings", async ({
  page,
}, testInfo) => {
  const { groupJid, orientationJid, phone, ...volunteer } =
    await fixture<Volunteer>("setup", "prompt");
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

    // A no asks once more, saying why the groups matter; going back keeps
    // them on the notice.
    const whatsappChoice = page.getByRole("combobox", {
      name: "Add me to WhatsApp groups",
    });
    await whatsappChoice.click();
    await page.getByRole("option", { exact: true, name: "No" }).click();
    await agree.click();
    const optOut = page.getByRole("alertdialog", {
      name: "Stay out of WhatsApp groups?",
    });
    await expect(
      optOut.getByText(/communication with volunteers happens on WhatsApp/)
    ).toBeVisible();
    await optOut.getByRole("button", { name: "Go back" }).click();
    await expect(optOut).toBeHidden();
    await expect(page).toHaveURL(/\/privacy-consent/);

    await whatsappChoice.click();
    await page.getByRole("option", { exact: true, name: "Yes" }).click();
    await agree.click();
    await expect(page).toHaveURL(/\/teams$/, { timeout: 20_000 });

    // Agreeing records the account consent and the 18+ declaration.
    const agreed = await fixture("consents", "prompt");
    expect(agreed).toEqual({
      account: answer(true),
      age_18_plus: answer(true),
      whatsapp_groups: answer(true),
    });

    // A yes adds them to their default group but never takes them out of
    // the orientation group, where admins and hosts stay on purpose.
    await expect
      .poll(() => fixture<string[]>("default-group-jobs", "prompt"), {
        timeout: 20_000,
      })
      .toEqual(["completed"]);
    const orientationRemovals = await gowa("removals", orientationJid ?? "");
    expect(orientationRemovals).not.toContain(phone.replace("+", ""));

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
    expect(await fixture("consents", "prompt")).toMatchObject({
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
    // Turning it off asks the same question first.
    await whatsapp.click();
    await expect(
      optOut.getByText(/communication with volunteers happens on WhatsApp/)
    ).toBeVisible();
    await optOut.getByRole("button", { name: "Stay in groups" }).click();
    await expect(optOut).toBeHidden();
    await expect(whatsapp).toBeChecked();
    await whatsapp.click();
    await optOut.getByRole("button", { name: "Leave groups" }).click();
    await expect(page.getByText("Your choice is saved")).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("switch", { name: "Add me to WhatsApp groups" })
    ).not.toBeChecked();

    const withdrawn = await fixture("consents", "prompt");
    expect(withdrawn).toMatchObject({ whatsapp_groups: answer(false) });

    // Withdrawing takes them out of their team's WhatsApp group.
    let removed: string[] = [];
    await expect
      .poll(
        async () => {
          removed = await gowa("removals", groupJid);
          return removed;
        },
        { timeout: 20_000 }
      )
      .toContain(phone.replace("+", ""));
    await testInfo.attach("consents.json", {
      body: JSON.stringify(
        { agreed, orientationRemovals, removed, withdrawn },
        null,
        2
      ),
      contentType: "application/json",
    });
  } finally {
    await fixture("cleanup", "prompt");
  }
});

test("a volunteer who agreed to the old analytics wording is asked again, and only about analytics", async ({
  page,
}, testInfo) => {
  const { email, password } = await fixture<Volunteer>(
    "setup",
    "old-analytics"
  );
  try {
    // The older analytics answer no longer counts; the others still do.
    const before = await fixture("consents", "old-analytics");
    expect(before).toEqual({
      account: answer(true),
      age_18_plus: answer(true),
      photos: answer(true),
      whatsapp_groups: answer(true),
    });

    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: { email, password },
      headers: { "x-forwarded-for": "192.0.2.225" },
    });
    expect(signIn.ok()).toBe(true);

    // No trip through the notice: only the analytics question returns.
    await page.goto("/teams");
    await expect(page).toHaveURL(/\/teams$/);
    const question = page.getByRole("complementary", {
      name: "Usage statistics",
    });
    await expect(question).toBeVisible();

    await page.goto("/settings/privacy");
    await expect(
      question.getByText(/where you click and scroll on them/)
    ).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Help improve the dashboard" })
    ).not.toBeChecked();

    await question.getByRole("button", { name: "Share usage" }).click();
    await expect(question).toBeHidden();
    await page.reload();
    await expect(
      page.getByRole("switch", { name: "Help improve the dashboard" })
    ).toBeChecked();
    const after = await fixture<Record<string, { noticeVersion: string }>>(
      "consents",
      "old-analytics"
    );
    expect(after).toMatchObject({ analytics: answer(true) });
    expect(after.analytics?.noticeVersion).not.toBe("2026-12-01");
    await testInfo.attach("consents.json", {
      body: JSON.stringify({ after, before }, null, 2),
      contentType: "application/json",
    });
  } finally {
    await fixture("cleanup", "old-analytics");
  }
});

test("signing in after a temporary ban expires puts the volunteer back in their WhatsApp groups", async ({
  page,
}, testInfo) => {
  const { groupJid, phone, ...volunteer } = await fixture<Volunteer>(
    "setup",
    "expired-ban"
  );
  try {
    expect(await fixture("banned", "expired-ban")).toEqual({ banned: true });
    expect(await gowa("adds", groupJid)).toEqual([]);

    // Better Auth lifts the expired ban as the session is created.
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: volunteer,
      // Its own address, so the sign-in rate limit never sees other specs.
      headers: { "x-forwarded-for": "192.0.2.220" },
    });
    expect(signIn.ok()).toBe(true);
    expect(await fixture("banned", "expired-ban")).toEqual({ banned: false });

    let added: string[] = [];
    await expect
      .poll(
        async () => {
          added = await gowa("adds", groupJid);
          return added;
        },
        { timeout: 20_000 }
      )
      .toContain(phone.replace("+", ""));
    await testInfo.attach("expired-ban.json", {
      body: JSON.stringify({ added, groupJid }, null, 2),
      contentType: "application/json",
    });
  } finally {
    await fixture("cleanup", "expired-ban");
  }
});

test("a volunteer is asked about photos once, on an event they have joined", async ({
  page,
}, testInfo) => {
  const {
    eventId,
    groupJid: _groupJid,
    phone: _phone,
    ...volunteer
  } = await fixture<Volunteer>("setup", "photos");
  try {
    if (!eventId) {
      throw new Error("The photos volunteer has no event");
    }
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: volunteer,
      // Its own address, so the sign-in rate limit never sees other specs.
      headers: { "x-forwarded-for": "192.0.2.221" },
    });
    expect(signIn.ok()).toBe(true);

    const question = page.getByRole("complementary", {
      name: "Photos at events",
    });
    // Not on pages where photos don't come up.
    await page.goto("/teams");
    await expect(page.getByRole("heading", { name: "Teams" })).toBeVisible();
    await expect(question).toBeHidden();

    await page.goto(`/events/${eventId}`);
    await expect(question).toBeVisible();
    await question
      .getByRole("button", { exact: true, name: "Use photos" })
      .click();
    await expect(question).toBeHidden();

    // Answered once: another visit doesn't ask again.
    await page.goto("/teams");
    await page.goto(`/events/${eventId}`);
    await expect(
      page.getByRole("heading", { name: "E2E Consent Photos Team" })
    ).toBeVisible();
    await expect(question).toBeHidden();

    const consents = await fixture("consents", "photos");
    expect(consents).toMatchObject({ photos: answer(true) });
    await testInfo.attach("photo-consent.json", {
      body: JSON.stringify(consents, null, 2),
      contentType: "application/json",
    });
  } finally {
    await fixture("cleanup", "photos");
  }
});
