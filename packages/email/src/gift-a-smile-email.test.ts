import { describe, expect, it, vi } from "vitest";

vi.mock("@pi-dash/env/server", () => ({
  env: { APP_NAME: "PI", APP_URL: "https://dash.test" },
}));

import { FOOTER_NOTE_PLACEHOLDER, renderGiftASmileEmail } from ".";

// Ways it goes wrong: text a donor or organiser wrote lands unescaped; a wish,
// its price or the total goes missing; a link points nowhere or shows as a
// bare URL; the drawing loads from a relative path that no inbox resolves; the
// dashboard's notification footer comes back.
describe("renderGiftASmileEmail", () => {
  it("renders the wishes, the total, the button and the note's link", async () => {
    const html = await renderGiftASmileEmail({
      cta: { label: "See the photos", url: "https://photos.test/album" },
      heading: "Thank you. 1 wish is on the way.",
      lists: [
        {
          title: "Wishes you funded",
          total: "₹400.00",
          wishes: [
            {
              child: "An 11-year-old in Kodathi, Bengaluru",
              item: "Remote control car",
              price: "₹400.00",
            },
          ],
        },
      ],
      note: {
        label: "Tell us here",
        text: "Would you rather not get it?",
        url: "https://dash.test/api/gift-a-smile/handover-note?b=1&t=2",
      },
      paragraphs: ['Your Fundraiser "<Asha & friends>" is live.'],
    });

    expect(html).toContain("Thank you. 1 wish is on the way.");
    expect(html).toContain("Remote control car");
    expect(html).toContain("An 11-year-old in Kodathi, Bengaluru");
    expect(html.match(/₹400\.00/g)).toHaveLength(2);
    expect(html).toContain('href="https://photos.test/album"');
    expect(html).toContain(
      'href="https://dash.test/api/gift-a-smile/handover-note?b=1&amp;t=2"'
    );
    expect(html).toContain("&lt;Asha &amp; friends&gt;");
    expect(html).not.toContain("<Asha");
    expect(html).toContain('src="https://dash.test/email/gift-a-smile.png"');
    expect(html).not.toContain(FOOTER_NOTE_PLACEHOLDER);
    expect(html).not.toContain("/settings/notifications");
  });

  it("renders a plain message without wishes, button or note", async () => {
    const html = await renderGiftASmileEmail({
      heading: "Your Gift a Smile refund",
      paragraphs: ["We have refunded ₹600.00 in full."],
    });

    expect(html).toContain("We have refunded ₹600.00 in full.");
    expect(html).not.toContain("Wishes you funded");
  });
});
