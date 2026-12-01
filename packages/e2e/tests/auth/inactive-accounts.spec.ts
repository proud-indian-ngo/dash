// @e2e-areas privacy
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

const execFileAsync = promisify(execFile);
const helperPath = path.resolve(
  import.meta.dirname,
  "../../helpers/inactive-user.ts"
);

type Ids = { goes: string; stays: string };

async function fixture<T>(action: string, ids?: Ids) {
  const { stdout } = await execFileAsync(
    "bun",
    ["run", helperPath, action, ...(ids ? [JSON.stringify(ids)] : [])],
    { env: process.env }
  );
  // The job logs to stdout too; the result is the last line.
  return JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as T;
}

/** Who the fake GoWA (where run-e2e.sh points the app) removed from a group. */
async function removals(groupJid: string) {
  const response = await fetch(
    `${process.env.WHATSAPP_API_URL}/__removals?group=${groupJid}`
  );
  return (await response.json()) as string[];
}

test("volunteers away for three years are warned, then erased unless they sign in", async ({
  page,
}, testInfo) => {
  const setup = await fixture<{
    groupJid: string;
    ids: Ids;
    password: string;
    goes: { phone: string };
    stays: { email: string };
  }>("setup");
  const { ids } = setup;
  try {
    // The first review warns both and erases no one.
    await fixture("review");
    const kept = { banned: false, erased: false, teams: 1, warned: true };
    expect(await fixture("state", ids)).toMatchObject({
      goes: { ...kept, signedIn: false },
      stays: { ...kept, signedIn: false },
    });

    // One signs in, which records the sign-in and keeps the account.
    const signIn = await page.request.post("/api/auth/sign-in/email", {
      data: { email: setup.stays.email, password: setup.password },
      headers: { "x-forwarded-for": "192.0.2.224" },
    });
    expect(signIn.ok()).toBe(true);
    await expect
      .poll(async () => {
        const state = await fixture<Record<string, { signedIn: boolean }>>(
          "state",
          ids
        );
        return state.stays?.signedIn;
      })
      .toBe(true);

    // Thirty days on, the one who stayed away is erased.
    await fixture("expire-warnings", ids);
    await fixture("review");
    const after = await fixture("state", ids);
    expect(after).toMatchObject({
      goes: {
        banned: true,
        erased: true,
        name: "Deleted volunteer",
        teams: 0,
      },
      stays: { ...kept, signedIn: true },
    });

    let removed: string[] = [];
    await expect
      .poll(
        async () => {
          removed = await removals(setup.groupJid);
          return removed;
        },
        { timeout: 20_000 }
      )
      .toContain(setup.goes.phone.replace("+", ""));
    await testInfo.attach("inactive.json", {
      body: JSON.stringify({ after, removed }, null, 2),
      contentType: "application/json",
    });

    // The one who signed in still uses the dashboard.
    await page.goto("/settings/privacy");
    await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  } finally {
    await fixture("cleanup", ids);
  }
});
