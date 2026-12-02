// @e2e-areas settings users
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

import { type Browser, expect, type Page, test } from "@playwright/test";

import { waitForZeroReady } from "../../fixtures/test";
import { mcpPost } from "../../helpers/mcp";
import { base32Key, signInWithApi, totpCode } from "../../helpers/two-factor";
import { ListPage } from "../../pages/list-page";

const execFileAsync = promisify(execFile);
const helperPath = path.resolve(
  import.meta.dirname,
  "../../helpers/two-factor-users.ts"
);

type Person =
  | "backup"
  | "custom"
  | "inactive"
  | "oauth"
  | "optional"
  | "pending"
  | "reset"
  | "totp"
  | "unverified";

interface Fixture {
  backupCodes: string[];
  email: string;
  password: string;
  userId: string;
  verificationToken: string;
}

interface FixtureState {
  audits: {
    action: string;
    actorRole: string;
    outcome: string;
    targetId: string | null;
  }[];
  emailVerified: boolean;
  isActive: boolean;
  sessions: number;
  twoFactorEnabled: boolean;
}

async function fixture<T>(action: "setup" | "state", person: Person) {
  const { stdout } = await execFileAsync(
    "bun",
    ["run", helperPath, action, person],
    { env: process.env }
  );
  return JSON.parse(stdout.trim()) as T;
}

/** Fills the login form; the two-factor step, if any, comes next. */
async function submitPassword(page: Page, person: Fixture, url = "/login") {
  await page.goto(url);
  await page.getByLabel("Email").fill(person.email);
  await page.locator("#password").fill(person.password);
  await page.getByRole("button", { name: "Log in" }).click();
}

const challengeHeading = (page: Page) =>
  page.getByRole("heading", { name: "Two-factor authentication" });

/** Signs in through the API into a fresh browser context. */
async function signedInPage(browser: Browser, person: Fixture) {
  const context = await browser.newContext();
  const response = await signInWithApi(context.request, person);
  expect(response.ok()).toBe(true);
  return await context.newPage();
}

/** Sets up two-factor on the open enrolment form from its manual key. */
async function enrol(page: Page, password: string) {
  await page
    .getByRole("textbox", { exact: true, name: "Password" })
    .fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByRole("img", { name: "Authenticator QR code" })
  ).toBeVisible();
  const key =
    (await page.getByTestId("two-factor-manual-key").textContent()) ?? "";
  await page
    .getByLabel("6-digit code from the app")
    .fill(totpCode(base32Key(key)));
  await page.getByRole("button", { name: "Turn on two-factor" }).click();
  await expect(page.getByRole("list", { name: "Backup codes" })).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Backup codes" }).getByRole("listitem")
  ).toHaveCount(10);
  await page.getByRole("button", { name: "I've saved my codes" }).click();
}

test.describe("Two-factor authentication", () => {
  test("an admin without two-factor must enrol before the dashboard works", async ({
    page,
  }) => {
    test.slow();
    const admin = await fixture<Fixture>("setup", "pending");

    await submitPassword(page, admin, "/login?redirect=%2Fjobs");
    await page.waitForURL(/\/two-factor-setup/);
    await expect(
      page.getByRole("heading", { name: "Turn on two-factor authentication" })
    ).toBeVisible();

    // The server holds back the role's permissions, not only the screen.
    expect((await page.request.get("/api/jobs/stats")).status()).toBe(403);

    await enrol(page, admin.password);
    await page.waitForURL("/jobs");
    await expect(
      page.getByRole("heading", { exact: true, name: "Jobs" })
    ).toBeVisible();
    expect((await page.request.get("/api/jobs/stats")).status()).toBe(200);

    const state = await fixture<FixtureState>("state", "pending");
    expect(state.twoFactorEnabled).toBe(true);
    const actions = state.audits.map((row) => `${row.action}:${row.outcome}`);
    expect(actions).toContain("account.two_factor.setup:success");
    expect(actions).toContain("account.two_factor.enable:success");
  });

  test("a volunteer signs in with an authenticator code and trusts the device", async ({
    page,
  }) => {
    const volunteer = await fixture<Fixture>("setup", "totp");

    await submitPassword(page, volunteer);
    await expect(challengeHeading(page)).toBeVisible();
    await page.getByLabel("Authentication code").fill("000000");
    await page.getByRole("button", { name: "Verify and log in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();

    await page.getByLabel("Authentication code").fill(totpCode());
    await page.getByRole("switch", { name: "Trust this device" }).click();
    await page.getByRole("button", { name: "Verify and log in" }).click();
    await page.waitForURL("/");
    await expect(
      page.getByRole("heading", { name: "Dashboard" })
    ).toBeVisible();

    // Dropping the session but keeping the trusted-device cookie skips the
    // code next time.
    await page.context().clearCookies({ name: /session_token/ });
    await submitPassword(page, volunteer);
    await page.waitForURL("/");
    await expect(
      page.getByRole("heading", { name: "Dashboard" })
    ).toBeVisible();
  });

  test("a backup code signs in once", async ({ browser, page }) => {
    const volunteer = await fixture<Fixture>("setup", "backup");
    const [code] = volunteer.backupCodes;

    await submitPassword(page, volunteer);
    await expect(challengeHeading(page)).toBeVisible();
    await page
      .getByRole("button", { name: "Use a backup code instead" })
      .click();
    await page.getByLabel("Backup code").fill(code ?? "");
    await page.getByRole("button", { name: "Verify and log in" }).click();
    await page.waitForURL("/");
    await expect(
      page.getByRole("heading", { name: "Dashboard" })
    ).toBeVisible();

    // The same code is spent.
    const other = await browser.newContext();
    try {
      const signIn = await other.request.post("/api/auth/sign-in/email", {
        data: { email: volunteer.email, password: volunteer.password },
      });
      expect(await signIn.json()).toMatchObject({ twoFactorRedirect: true });
      const reused = await other.request.post(
        "/api/auth/two-factor/verify-backup-code",
        { data: { code } }
      );
      expect(reused.ok()).toBe(false);
    } finally {
      await other.close();
    }
  });

  test("a volunteer turns two-factor on in Settings and off again", async ({
    browser,
  }) => {
    const volunteer = await fixture<Fixture>("setup", "optional");
    const page = await signedInPage(browser, volunteer);
    await page.goto("/settings/account");
    await waitForZeroReady(page);
    const row = page.getByRole("region", {
      name: "Two-factor authentication",
    });
    await expect(row).toContainText("Off");

    await row.getByRole("button", { name: "Turn on" }).click();
    await enrol(page, volunteer.password);
    await expect(row).toContainText("On");
    expect(
      (await fixture<FixtureState>("state", "optional")).twoFactorEnabled
    ).toBe(true);

    await row.getByRole("button", { name: "Turn off" }).click();
    await page
      .getByRole("textbox", { exact: true, name: "Password" })
      .fill(volunteer.password);
    await page.getByRole("button", { name: "Turn off two-factor" }).click();
    await expect(row).toContainText("Off");
    const state = await fixture<FixtureState>("state", "optional");
    expect(state.twoFactorEnabled).toBe(false);
    expect(state.audits.map((audit) => audit.action)).toContain(
      "account.two_factor.disable"
    );
  });

  test("a super_admin resets a lost phone, and the admin must enrol again", async ({
    browser,
    page,
  }) => {
    test.slow();
    const admin = await fixture<Fixture>("setup", "reset");
    const superAdmin = await browser.newContext({
      storageState: path.resolve(
        import.meta.dirname,
        "../../.auth/super_admin.json"
      ),
    });
    try {
      const usersPage = await superAdmin.newPage();
      await usersPage.goto("/users");
      await expect(
        usersPage.getByRole("heading", { name: "Users" })
      ).toBeVisible();
      await usersPage.getByPlaceholder("Search users...").fill(admin.email);
      const userRow = usersPage
        .getByRole("row")
        .filter({ hasText: admin.email });
      await expect(userRow).toBeVisible({ timeout: 30_000 });
      await new ListPage(usersPage).openRowActionAndClick(
        userRow,
        "Reset two-factor"
      );
      await usersPage
        .getByRole("alertdialog")
        .getByRole("button", { name: "Reset two-factor" })
        .click();
      await expect(
        usersPage
          .locator("[data-sonner-toast]")
          .filter({ hasText: "Two-factor reset" })
      ).toBeVisible();
    } finally {
      await superAdmin.close();
    }

    const state = await fixture<FixtureState>("state", "reset");
    expect(state.twoFactorEnabled).toBe(false);
    expect(state.audits).toContainEqual(
      expect.objectContaining({
        action: "user.two_factor.reset",
        actorRole: "super_admin",
        outcome: "success",
        targetId: admin.userId,
      })
    );

    // No code step now, and the admin is sent to set it up again.
    await submitPassword(page, admin);
    await page.waitForURL(/\/two-factor-setup/);
    await expect(
      page.getByRole("heading", { name: "Turn on two-factor authentication" })
    ).toBeVisible();
  });

  test("an assistant's connect flow continues after the code step", async ({
    page,
    request,
  }) => {
    const volunteer = await fixture<Fixture>("setup", "oauth");
    const redirectUri = "http://127.0.0.1:9/e2e-assistant/callback";
    // Discovery, as an MCP client does it (mcp-connected-account.spec.ts).
    const challenged = await mcpPost(request, "tools/call", {
      arguments: {},
      name: "my_interests",
    });
    const metadataUrl =
      /resource_metadata="([^"]+)"/.exec(
        challenged.headers()["www-authenticate"] ?? ""
      )?.[1] ?? "";
    const resource = (await (
      await request.get(new URL(metadataUrl).pathname)
    ).json()) as { authorization_servers: string[]; resource: string };
    const issuer = new URL(resource.authorization_servers[0] ?? "");
    const server = (await (
      await request.get(
        `/.well-known/oauth-authorization-server${issuer.pathname}`
      )
    ).json()) as {
      authorization_endpoint: string;
      registration_endpoint: string;
    };
    const registered = await request.post(
      new URL(server.registration_endpoint).pathname,
      {
        data: {
          client_name: "E2E Two-Factor Assistant",
          grant_types: ["authorization_code"],
          redirect_uris: [redirectUri],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        },
      }
    );
    expect(registered.status()).toBe(201);
    const { client_id: clientId } = (await registered.json()) as {
      client_id: string;
    };
    const authorize = new URL(server.authorization_endpoint);
    authorize.search = new URLSearchParams({
      client_id: clientId,
      code_challenge: createHash("sha256")
        .update(randomBytes(32).toString("base64url"))
        .digest("base64url"),
      code_challenge_method: "S256",
      redirect_uri: redirectUri,
      resource: resource.resource,
      response_type: "code",
      scope: "openid profile email",
      state: "e2e-2fa",
    }).toString();

    await page.goto(`${authorize.pathname}${authorize.search}`);
    await page.waitForURL(/\/login\?/, { timeout: 30_000 });
    await page.getByLabel("Email").fill(volunteer.email);
    await page.locator("#password").fill(volunteer.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(challengeHeading(page)).toBeVisible();
    await page.getByLabel("Authentication code").fill(totpCode());
    await page.getByRole("button", { name: "Verify and log in" }).click();

    await page.waitForURL(/\/oauth\/consent\?/, { timeout: 30_000 });
    await expect(
      page.getByRole("heading", {
        name: "E2E Two-Factor Assistant wants to use your Proud Indian account",
      })
    ).toBeVisible();
    await expect(
      page.getByText(`Signed in as ${volunteer.email}`)
    ).toBeVisible();
  });

  test("a verification link does not sign in an account with two-factor", async ({
    page,
  }) => {
    const admin = await fixture<Fixture>("setup", "unverified");

    await page.goto(`/verify-email?token=${admin.verificationToken}`);
    await page.getByRole("button", { name: "Confirm email" }).click();
    await page.waitForURL(/\/login\?.*status=email-verified/);
    expect(await fixture<FixtureState>("state", "unverified")).toMatchObject({
      emailVerified: true,
      sessions: 0,
    });
    const current = await page.request.get("/api/auth/get-session");
    expect(await current.json()).toBeNull();

    // Signing in still asks for the code.
    await submitPassword(page, admin);
    await expect(challengeHeading(page)).toBeVisible();
  });

  test("a deactivated account comes back only after the code step", async ({
    page,
  }) => {
    const volunteer = await fixture<Fixture>("setup", "inactive");

    await submitPassword(page, volunteer);
    await expect(challengeHeading(page)).toBeVisible();
    expect(await fixture<FixtureState>("state", "inactive")).toMatchObject({
      isActive: false,
      sessions: 0,
    });

    await page.getByLabel("Authentication code").fill(totpCode());
    await page.getByRole("button", { name: "Verify and log in" }).click();
    await page.waitForURL("/");
    await expect(
      page.getByRole("heading", { name: "Dashboard" })
    ).toBeVisible();
    expect(await fixture<FixtureState>("state", "inactive")).toMatchObject({
      isActive: true,
      sessions: 1,
    });
  });

  test("a super_admin requires two-factor for a role, and its holders must enrol", async ({
    browser,
    page,
  }) => {
    test.slow();
    const holder = await fixture<Fixture>("setup", "custom");
    const superAdmin = await browser.newContext({
      storageState: path.resolve(
        import.meta.dirname,
        "../../.auth/super_admin.json"
      ),
    });
    try {
      const rolePage = await superAdmin.newPage();

      // Super admin's own requirement is locked on.
      await rolePage.goto("/settings/roles/super_admin");
      const lockedSwitch = rolePage.getByRole("switch", {
        name: "Require two-factor authentication",
      });
      await expect(lockedSwitch).toBeChecked();
      await expect(lockedSwitch).toBeDisabled();

      await rolePage.goto("/settings/roles/e2e_2fa_custom");
      const roleSwitch = rolePage.getByRole("switch", {
        name: "Require two-factor authentication",
      });
      await expect(roleSwitch).not.toBeChecked();
      await roleSwitch.click();
      await rolePage
        .getByRole("alertdialog")
        .getByRole("button", { name: "Require two-factor" })
        .click();
      await expect(
        rolePage
          .locator("[data-sonner-toast]")
          .filter({ hasText: "Two-factor is now required" })
      ).toBeVisible();
      await expect(roleSwitch).toBeChecked();
    } finally {
      await superAdmin.close();
    }

    const state = await fixture<FixtureState>("state", "custom");
    expect(state.audits).toContainEqual(
      expect.objectContaining({
        action: "role.two_factor.update",
        actorRole: "super_admin",
        outcome: "success",
        targetId: "e2e_2fa_custom",
      })
    );

    await submitPassword(page, holder, "/login?redirect=%2Fsettings%2Faccount");
    await page.waitForURL(/\/two-factor-setup/);
    await enrol(page, holder.password);
    await page.waitForURL("/settings/account");
    // The role requires it, so Settings offers no way to turn it off.
    await expect(
      page.getByRole("button", { exact: true, name: "Turn off" })
    ).toHaveCount(0);
  });
});
