import { describe, expect, it } from "vitest";

import {
  generateWishPublicId,
  publicCampaignStatus,
  reviewWishImport,
  WISH_IMPORT_HEADERS,
} from "./gift-a-smile";

const ITEMS = [
  { name: "Badminton set", pricePaise: 60_000 },
  { name: "School bag", pricePaise: 85_000 },
];

const HEADERS = [...WISH_IMPORT_HEADERS];

// Synthetic children only.
const row = (overrides: Record<string, string> = {}) => ({
  Age: "7",
  Centre: "Test Centre A",
  "Child name": "Asha Example",
  Class: "2",
  "First name": "",
  Gender: "Girl",
  Item: "Badminton set",
  Neighbourhood: "Bellandur, Bengaluru",
  ...overrides,
});

describe("generateWishPublicId", () => {
  it("makes eight unambiguous characters, different each time", () => {
    const ids = new Set(
      Array.from({ length: 500 }, () => generateWishPublicId())
    );
    expect(ids.size).toBe(500);
    for (const id of ids) {
      expect(id).toMatch(/^[2-9a-hjkmnp-z]{8}$/);
    }
  });
});

describe("publicCampaignStatus", () => {
  const campaign = {
    closesAt: Date.UTC(2027, 1, 21),
    opensAt: Date.UTC(2027, 1, 1),
  };

  it("keeps a draft a draft whatever the date", () => {
    expect(
      publicCampaignStatus(
        { ...campaign, status: "draft" },
        Date.UTC(2027, 1, 5)
      )
    ).toBe("draft");
  });

  it("shows an opened wishlist as draft until its opening time", () => {
    expect(
      publicCampaignStatus(
        { ...campaign, status: "open" },
        campaign.opensAt - 1
      )
    ).toBe("draft");
    expect(
      publicCampaignStatus({ ...campaign, status: "open" }, campaign.opensAt)
    ).toBe("open");
  });

  it("shows an open wishlist as closed from its closing time", () => {
    expect(
      publicCampaignStatus({ ...campaign, status: "open" }, campaign.closesAt)
    ).toBe("closed");
  });

  it("passes closed and handed over through", () => {
    expect(publicCampaignStatus({ ...campaign, status: "closed" }, 0)).toBe(
      "closed"
    );
    expect(
      publicCampaignStatus({ ...campaign, status: "handed_over" }, 0)
    ).toBe("handed_over");
  });
});

describe("reviewWishImport", () => {
  it("reads a clean row and prices it from the Item list", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: HEADERS,
      items: ITEMS,
      rows: [row({ Item: "  badminton SET " })],
    });
    expect(review.missingColumns).toEqual([]);
    expect(review.importable).toBe(1);
    expect(review.flagged).toBe(0);
    expect(review.rows[0]).toMatchObject({
      age: 7,
      centre: "Test Centre A",
      className: "2",
      firstName: "Asha",
      fullName: "Asha Example",
      issues: [],
      item: "Badminton set",
      line: 2,
      pricePaise: 60_000,
    });
    expect(review.items).toEqual([
      { count: 1, name: "Badminton set", pricePaise: 60_000 },
    ]);
    expect(review.neighbourhoods).toEqual([
      { count: 1, name: "Bellandur, Bengaluru" },
    ]);
  });

  it("uses the First name column when it is filled", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: HEADERS,
      items: ITEMS,
      rows: [row({ "First name": "Ashu" })],
    });
    expect(review.rows[0]?.firstName).toBe("Ashu");
  });

  it("accepts other spellings of the headers", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: [
        "name",
        "AGE",
        "Neighborhood",
        "center",
        "gender",
        "grade",
        "wish",
      ],
      items: ITEMS,
      rows: [
        {
          AGE: "9",
          center: "Test Centre B",
          gender: "Boy",
          grade: "4",
          name: "Ravi Sample",
          Neighborhood: "HSR Layout, Bengaluru",
          wish: "School bag",
        },
      ],
    });
    expect(review.missingColumns).toEqual([]);
    expect(review.importable).toBe(1);
  });

  it("names the columns a file lacks and reads no rows", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: ["Child name", "Age"],
      items: ITEMS,
      rows: [{ Age: "7", "Child name": "Asha Example" }],
    });
    expect(review.missingColumns).toEqual([
      "Neighbourhood",
      "Centre",
      "Gender",
      "Class",
      "Item",
    ]);
    expect(review.rows).toEqual([]);
    expect(review.importable).toBe(0);
  });

  it("flags a missing field, an unknown Item and an age that is no number", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: HEADERS,
      items: ITEMS,
      rows: [
        row({ Centre: "" }),
        row({ "Child name": "Bina Example", Item: "Drone" }),
        row({ Age: "seven", "Child name": "Chitra Example" }),
      ],
    });
    expect(review.rows.map((r) => r.issues)).toEqual([
      [{ field: "Centre", kind: "missing_field" }],
      [{ kind: "unknown_item" }],
      [{ kind: "invalid_age" }],
    ]);
    expect(review.importable).toBe(0);
    expect(review.flagged).toBe(3);
    // A row that will not import is left out of the Item and Neighbourhood counts.
    expect(review.items).toEqual([]);
  });

  it("flags an odd age but still imports the row", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: HEADERS,
      items: ITEMS,
      rows: [
        row({ Age: "19" }),
        row({ Age: "2", "Child name": "Dev Example" }),
      ],
    });
    expect(review.rows.map((r) => r.issues)).toEqual([
      [{ kind: "odd_age" }],
      [{ kind: "odd_age" }],
    ]);
    expect(review.importable).toBe(2);
    expect(review.flagged).toBe(2);
  });

  it("flags a child repeated in the file or already on the list", () => {
    const review = reviewWishImport({
      existingChildren: [{ centre: "test centre b", fullName: "RAVI  sample" }],
      headers: HEADERS,
      items: ITEMS,
      rows: [
        row(),
        row({ "Child name": "asha  EXAMPLE" }),
        // Same name at another centre is a different child.
        row({ Centre: "Test Centre C" }),
        row({ Centre: "Test Centre B", "Child name": "Ravi Sample" }),
      ],
    });
    expect(review.rows.map((r) => r.issues)).toEqual([
      [],
      [{ kind: "duplicate_child" }],
      [],
      [{ kind: "duplicate_child" }],
    ]);
    expect(review.importable).toBe(2);
  });

  it("flags a row the CSV reader could not read cleanly", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: HEADERS,
      items: ITEMS,
      rowIssues: ["extra_cells"],
      rows: [row()],
    });
    expect(review.rows[0]?.issues).toEqual([{ kind: "unreadable" }]);
    expect(review.importable).toBe(0);
  });
});
