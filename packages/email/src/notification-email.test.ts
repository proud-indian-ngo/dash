import { describe, expect, it, vi } from "vitest";

vi.mock("@pi-dash/env/server", () => ({
  env: { APP_NAME: "PI", APP_URL: "https://dash.test" },
}));

import { FOOTER_NOTE_PLACEHOLDER, renderNotificationEmail } from ".";

// Ways the footer goes wrong: a public recipient (a donor, a Fundraiser's
// organiser) sees the unreplaced placeholder or a link to dashboard settings
// they have no account for; a dashboard user loses the per-recipient slot.
describe("renderNotificationEmail footer", () => {
  const props = { heading: "Thank you", paragraphs: ["We have received it."] };

  it("keeps the per-recipient slot and settings link for dashboard users", async () => {
    const html = await renderNotificationEmail(props);

    expect(html).toContain(FOOTER_NOTE_PLACEHOLDER);
    expect(html).toContain("https://dash.test/settings/notifications");
  });

  it("leaves both out for someone without a dashboard account", async () => {
    const html = await renderNotificationEmail({ ...props, public: true });

    expect(html).not.toContain(FOOTER_NOTE_PLACEHOLDER);
    expect(html).not.toContain("/settings/notifications");
    expect(html).toContain("Proud Indian NGO");
  });
});
