// @e2e-areas privacy settings
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

const execFileAsync = promisify(execFile);
const helperPath = path.resolve(
  import.meta.dirname,
  "../../helpers/consent-user.ts"
);

async function fixture<T>(action: "cleanup" | "erased" | "setup") {
  const { stdout } = await execFileAsync(
    "bun",
    ["run", helperPath, action, "erase"],
    { env: process.env }
  );
  return JSON.parse(stdout.trim()) as T;
}

async function posthogDeletion<T>(action: "queued" | "user-id", arg: string) {
  const { stdout } = await execFileAsync(
    "bun",
    [
      "run",
      path.resolve(import.meta.dirname, "../../helpers/posthog-deletion.ts"),
      action,
      arg,
    ],
    { env: process.env }
  );
  return JSON.parse(stdout.trim()) as T;
}

interface Volunteer {
  email: string;
  groupJid: string;
  password: string;
  phone: string;
}

/** Who the fake GoWA (where run-e2e.sh points the app) removed from a group. */
async function removals(groupJid: string) {
  const gateway = process.env.WHATSAPP_API_URL;
  if (!gateway) {
    throw new Error("WHATSAPP_API_URL is required");
  }
  const response = await fetch(`${gateway}/__removals?group=${groupJid}`);
  return (await response.json()) as string[];
}

test("a volunteer deletes their own account: scrubbed, signed out and out of their groups", async ({
  page,
}, testInfo) => {
  const { groupJid, phone, ...volunteer } = await fixture<Volunteer>("setup");
  try {
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: volunteer,
      // Its own address, so the sign-in rate limit never sees other specs.
      headers: { "x-forwarded-for": "192.0.2.222" },
    });
    expect(signIn.ok()).toBe(true);
    const { id } = await posthogDeletion<{ id: string }>(
      "user-id",
      volunteer.email
    );

    await page.goto("/settings/privacy");
    await page.getByRole("button", { name: "Delete my account" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete your account?" });

    // A wrong password is refused and nothing changes.
    await dialog.getByLabel("Your password").fill("not-the-password");
    await dialog.getByRole("button", { name: "Delete my account" }).click();
    await expect(page.getByText("That password isn't right.")).toBeVisible();
    expect(await fixture("erased")).toEqual({ request: null });

    await dialog.getByLabel("Your password").fill(volunteer.password);
    await dialog.getByRole("button", { name: "Delete my account" }).click();
    await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });

    const erased = await fixture<Record<string, unknown>>("erased");
    expect(erased).toEqual({
      bankAccounts: 0,
      consents: expect.objectContaining({
        account: expect.objectContaining({ granted: false }),
        whatsapp_groups: expect.objectContaining({ granted: false }),
      }),
      // Past attendance stays, without a name; the upcoming event goes.
      events: [{ attendance: "present", past: true }],
      // The Kalakriti place stays, without their details.
      kalakriti: [{ email: null, name: "Deleted volunteer", phone: null }],
      logins: 0,
      request: { kind: "erasure", status: "done" },
      rsvpVotes: 0,
      sessions: 0,
      teams: 0,
      user: {
        banned: true,
        email: expect.stringMatching(/^deleted-.+@deleted\.invalid$/),
        emailIsPlaceholder: true,
        name: "Deleted volunteer",
        phone: null,
      },
    });

    expect(await posthogDeletion("queued", id)).toEqual({ total: 1 });

    // The old password no longer signs in.
    const again = await page.request.post("/api/auth/sign-in/email", {
      data: volunteer,
      headers: { "x-forwarded-for": "192.0.2.222" },
    });
    expect(again.ok()).toBe(false);

    let removed: string[] = [];
    await expect
      .poll(
        async () => {
          removed = await removals(groupJid);
          return removed;
        },
        { timeout: 20_000 }
      )
      .toContain(phone.replace("+", ""));
    await testInfo.attach("erased.json", {
      body: JSON.stringify({ erased, groupJid, removed }, null, 2),
      contentType: "application/json",
    });
  } finally {
    await fixture("cleanup");
  }
});
