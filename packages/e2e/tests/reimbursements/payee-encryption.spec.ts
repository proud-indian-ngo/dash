import { execFile } from "node:child_process";
import { randomInt } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test, waitForZeroReady } from "../../fixtures/test";
import { lockBankAccounts } from "../../helpers/bank-account-lock";
import { chargeRequestTo } from "../../helpers/request-event";
import { openSettingsPage } from "../../helpers/settings";
import { ReimbursementPage } from "../../pages/reimbursement-page";

const execFileAsync = promisify(execFile);

const VOLUNTEER_AUTH = path.resolve(
  import.meta.dirname,
  "../../.auth/volunteer.json"
);

/** Puts the volunteer's saved accounts back to the seeded one. */
async function resetAccounts(email: string) {
  await execFileAsync(
    "bun",
    [
      "run",
      path.resolve(import.meta.dirname, "../../helpers/bank-accounts-reset.ts"),
      email,
    ],
    { env: process.env }
  );
}

/**
 * Payee account numbers and UPI IDs are stored encrypted and reach browsers
 * only masked. A volunteer saves an account and claims to it; the super
 * admin, who pays, reveals the details, and the reveal is in the audit log.
 * Nothing Zero sent the volunteer's browser holds the full values.
 */
test.describe("Payee details stay encrypted", () => {
  let release: (() => Promise<void>) | undefined;

  test.beforeEach(async ({ page: _page }, testInfo) => {
    test.skip(
      testInfo.project.name !== "super_admin",
      "Super admin pays and reads the audit log; the volunteer claims"
    );
    // The account is added to the volunteer, whose accounts the volunteer
    // project's specs also change.
    release = await lockBankAccounts(testInfo, "volunteer");
  });

  test.afterEach(async ({ volunteerEmail }) => {
    try {
      await resetAccounts(volunteerEmail);
    } finally {
      await release?.();
      release = undefined;
    }
  });

  test("masks a saved account and its claim, and audits finance's reveal", async ({
    baseURL,
    browser,
    page,
  }) => {
    test.slow();
    const stamp = `${Date.now()}${randomInt(0, 1000)}`;
    // Never the seeded account's last four (7890).
    const accountNumber = `55${stamp.slice(-6)}${String(randomInt(1000, 7000))}`;
    const last4 = accountNumber.slice(-4);
    const upiId = `e2e.enc.${stamp}@okaxis`;
    const accountName = `E2E Encrypted ${stamp}`;
    const title = `E2E Encrypted payee ${stamp}`;

    const volunteerContext = await browser.newContext({
      baseURL,
      storageState: VOLUNTEER_AUTH,
    });
    let requestId = "";
    const received: string[] = [];
    try {
      const volunteerPage = await volunteerContext.newPage();
      // Everything Zero sends this browser, from before it connects.
      volunteerPage.on("websocket", (socket) => {
        socket.on("framereceived", ({ payload }) => {
          received.push(
            typeof payload === "string" ? payload : payload.toString("utf8")
          );
        });
      });

      // Saved in Settings, shown masked.
      const dialog = await openSettingsPage(
        volunteerPage,
        "/settings/bank-accounts",
        "Bank accounts"
      );
      await dialog.getByLabel("Account name").fill(accountName);
      await dialog.getByLabel("Account number").fill(accountNumber);
      await dialog.getByLabel("IFSC code").fill("TEST0000005");
      await dialog.getByLabel("UPI ID or mobile number").fill(upiId);
      await dialog.getByRole("button", { name: "Add account" }).click();
      await expect(
        volunteerPage.getByText("Bank account and UPI added")
      ).toBeVisible({ timeout: 15_000 });
      const row = dialog
        .locator("[data-slot='settings-list-item']")
        .filter({ hasText: accountName });
      await expect(
        row.getByText(`•••• ${last4} · TEST0000005 · UPI e2•••@okaxis`)
      ).toBeVisible({ timeout: 15_000 });
      await expect(dialog.getByText(accountNumber)).toHaveCount(0);

      // A claim paid to it.
      const reimbursements = new ReimbursementPage(
        volunteerPage,
        "reimbursement"
      );
      await reimbursements.navigateToNew();
      const picker = volunteerPage
        .getByRole("group")
        .filter({ hasText: "Bank Account" })
        .getByRole("combobox");
      await expect(picker).toBeVisible({ timeout: 15_000 });
      await picker.click();
      await volunteerPage
        .getByRole("option")
        .filter({ hasText: accountName })
        .click();
      await expect(picker).toContainText(accountName);
      await reimbursements.form.fillTitle(title);
      await reimbursements.form.selectCity("Bangalore");
      await chargeRequestTo(volunteerPage, "Organisation (admin)");
      await reimbursements.selectExpenseDate();
      await reimbursements.form.fillLineItem({
        amount: "250",
        description: "Paid by UPI",
      });
      await reimbursements.form.submit();
      await reimbursements.waitForDetail(title);
      requestId = reimbursements.currentRequestId();
      const claimantPaidTo = volunteerPage.getByRole("region", {
        name: "Paid to",
      });
      await expect(
        claimantPaidTo.getByText(`•••• ${last4}`, { exact: true })
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        claimantPaidTo.getByText("e2•••@okaxis", { exact: true })
      ).toBeVisible();
    } finally {
      await volunteerContext.close();
    }

    // The saved account synced to its owner, masked: its name arrived, its
    // number and UPI ID never did.
    const synced = received.join("\n");
    expect(synced).toContain(accountName);
    expect(synced).toContain("e2•••@okaxis");
    expect(synced).not.toContain(accountNumber);
    expect(synced).not.toContain(upiId);

    // Finance pays: masked until revealed, then in full with copy buttons.
    await page.goto(`/reimbursements/${requestId}`);
    await waitForZeroReady(page);
    await expect(page.getByRole("heading", { name: title })).toBeVisible({
      timeout: 30_000,
    });
    const paidTo = page.getByRole("region", { name: "Paid to" });
    await expect(
      paidTo.getByText(`•••• ${last4}`, { exact: true })
    ).toBeVisible({ timeout: 15_000 });
    await expect(paidTo.getByText(accountNumber)).toHaveCount(0);
    await paidTo.getByRole("button", { name: "Reveal" }).click();
    await expect(paidTo.getByText(accountNumber, { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(paidTo.getByText(upiId, { exact: true })).toBeVisible();
    await expect(
      paidTo.getByRole("button", { name: "Copy Account number" })
    ).toBeVisible();
    await expect(
      paidTo.getByRole("button", { name: "Copy UPI ID" })
    ).toBeVisible();

    // The reveal is in the audit log, against this request.
    await page.goto("/audit-log");
    await expect(
      page.getByRole("heading", { name: "Audit Log" })
    ).toBeVisible();
    await page
      .getByPlaceholder("Search actor, action, or target...")
      .fill(requestId);
    await expect(
      page.getByText("reimbursement.bank_account.reveal").first()
    ).toBeVisible({ timeout: 15_000 });
  });
});
