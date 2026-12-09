import { describe, expect, it } from "bun:test";

import { generateGiftCardsPdf } from "./gift-cards";
import { pdfWords } from "./pdf-text.test-helper";

// Synthetic children.
const card = (n: number) => ({
  firstName: `Child${n}`,
  signOff: n % 2 ? "Kavya" : "Proud Indian",
  text: `Greeting number ${n}.`,
});

const props = {
  day: "2027-02-14",
  neighbourhood: "Bellandur, Bengaluru",
  title: "Gift a Smile 2027",
};

describe("generateGiftCardsPdf", () => {
  it("puts six Cards on a sheet, in the order given", async () => {
    const pdf = await generateGiftCardsPdf({
      ...props,
      cards: Array.from({ length: 7 }, (_, i) => card(i + 1)),
    });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)?.length).toBe(2);
    const words = (await pdfWords(pdf)).join(" ");
    expect(words).toContain("Child1");
    expect(words).toContain("Kavya");
    expect(words.indexOf("Child1")).toBeLessThan(words.indexOf("Child7"));
  });

  it("renders the same bytes for the same Cards", async () => {
    const cards = [card(1)];
    const a = await generateGiftCardsPdf({ ...props, cards });
    const b = await generateGiftCardsPdf({ ...props, cards });
    expect(a.equals(b)).toBe(true);
  });

  it("fits the longest Message on one Card", async () => {
    const pdf = await generateGiftCardsPdf({
      ...props,
      cards: [
        { firstName: "Child1", signOff: "A friend", text: "W".repeat(200) },
      ],
    });
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBe(1);
  });
});
