import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "../../fixtures/test";

const execFileAsync = promisify(execFile);
const helperPath = path.resolve(
  import.meta.dirname,
  "../../helpers/retention.ts"
);

async function fixture<T>(action: "apply" | "cleanup" | "setup" | "state") {
  const { stdout } = await execFileAsync("bun", ["run", helperPath, action], {
    env: process.env,
  });
  return JSON.parse(stdout.trim()) as T;
}

test.describe("Retention (super admin)", () => {
  test("prunes logs past their period and keeps money and open requests", async ({
    page,
  }, testInfo) => {
    try {
      const before = await fixture("setup");
      expect(before).toMatchObject({
        requests: ["old", "open", "recent"],
        sessions: ["old", "recent"],
      });
      await fixture("apply");
      const after = await fixture<Record<string, unknown>>("state");
      expect(after).toEqual({
        audit: {
          // Past 13 months, a team edit or an erasure loses its actor's name;
          // a money entry, and anything newer, keeps it.
          "old-data_rights.erase": "Name removed",
          "old-reimbursement.approve": "Retention Actor",
          "old-team.update": "Name removed",
          "recent-data_rights.erase": "Retention Actor",
          "recent-reimbursement.approve": "Retention Actor",
          "recent-team.update": "Retention Actor",
        },
        // Closed over 3 years ago goes; open ones stay however old.
        requests: ["open", "recent"],
        sessions: ["recent"],
      });
      await testInfo.attach("retention.json", {
        body: JSON.stringify({ after, before }, null, 2),
        contentType: "application/json",
      });

      await page.goto("/data-requests");
      await page
        .getByPlaceholder("Search by name or contact...")
        .fill("e2e-retention");
      await expect(
        page.getByRole("row").filter({ hasText: "e2e-retention recent" })
      ).toBeVisible();
      await expect(
        page.getByRole("row").filter({ hasText: "e2e-retention open" })
      ).toBeVisible();
      await expect(
        page.getByRole("row").filter({ hasText: "e2e-retention old" })
      ).toHaveCount(0);
    } finally {
      await fixture("cleanup");
    }
  });
});
