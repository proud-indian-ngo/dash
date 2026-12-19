import { describe, expect, it } from "vitest";

import {
  buildGiftDonorMessage,
  buildGiftFeed,
  buildFundraiserContributors,
  buildGiftResults,
  fundraiserSlugBase,
  publicFundraiserStatus,
  buildGiftStatus,
  flagGiftMessage,
  GIFT_STANDARD_GREETING,
  generateWishPublicId,
  giftCardFor,
  giftNoticeCoversHandoverNote,
  giftCorsOrigin,
  giftMarkers,
  giftSignOff,
  publicCampaignStatus,
  reviewWishImport,
  settleBasketWishes,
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

  it("gives a row with a Company to that company's in-kind Block", () => {
    const review = reviewWishImport({
      companies: ["Example Corp"],
      existingChildren: [],
      headers: HEADERS,
      items: ITEMS,
      rows: [
        row({ Company: " example CORP " }),
        row({ "Child name": "Ravi Sample", Company: "" }),
        row({ "Child name": "Meena Placeholder", Company: "Other Ltd" }),
      ],
    });
    expect(review.rows.map((r) => [r.company, r.issues])).toEqual([
      ["Example Corp", []],
      [null, []],
      ["Other Ltd", [{ kind: "unknown_company" }]],
    ]);
    expect(review.importable).toBe(2);
    expect(review.companies).toEqual([{ count: 1, name: "Example Corp" }]);
  });

  it("reads a sheet without a Company column as no company", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: HEADERS.filter((header) => header !== "Company"),
      items: ITEMS,
      rows: [row()],
    });
    expect(review.rows[0]?.company).toBeNull();
    expect(review.companies).toEqual([]);
  });

  it("imports a sheet without a Class column, and a row with Class blank", () => {
    const review = reviewWishImport({
      existingChildren: [],
      headers: HEADERS.filter((header) => header !== "Class"),
      items: ITEMS,
      rows: [row({ Class: "" })],
    });
    expect(review.missingColumns).toEqual([]);
    expect(review.importable).toBe(1);
    expect(review.rows[0]).toMatchObject({ className: "", issues: [] });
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

  it("refuses a Wish repeated in the file or already on the list", () => {
    const review = reviewWishImport({
      existingChildren: [
        {
          age: 7,
          centre: "test centre b",
          className: "2",
          fullName: "RAVI  sample",
          gender: "girl",
          item: "badminton set",
        },
      ],
      headers: HEADERS,
      items: ITEMS,
      rows: [
        row(),
        row({ "Child name": "asha  EXAMPLE", Item: "BADMINTON SET" }),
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

  it("imports a namesake at the same centre with a flag to check", () => {
    const review = reviewWishImport({
      existingChildren: [
        {
          age: 9,
          centre: "Test Centre A",
          className: "4",
          fullName: "Asha Example",
          gender: "Girl",
          item: "Badminton set",
        },
      ],
      headers: HEADERS,
      items: ITEMS,
      rows: [
        // Another Asha at the centre, younger and in another class.
        row(),
        // Twins: same everything but the gift.
        row({ Item: "School bag" }),
      ],
    });
    expect(review.rows.map((r) => r.issues)).toEqual([
      [{ kind: "namesake" }],
      [{ kind: "namesake" }],
    ]);
    expect(review.importable).toBe(2);
    expect(review.flagged).toBe(2);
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

const OPEN = {
  closesAt: Date.UTC(2027, 0, 20),
  handoverDates: ["2027-01-24"],
  opensAt: Date.UTC(2027, 0, 1),
  slug: "gift-a-smile-2027",
  status: "open" as const,
  title: "Gift a Smile 2027",
};
const DURING = Date.UTC(2027, 0, 10);
const publicWish = (
  publicId: string,
  state: "available" | "bought" | "covered" | "funded" | "held" = "available"
) => ({
  age: 7,
  item: "Badminton set",
  neighbourhood: "Bellandur, Bengaluru",
  pricePaise: 60_000,
  publicId,
  state,
});

describe("buildGiftFeed", () => {
  it("answers a null campaign when there is none", () => {
    expect(buildGiftFeed(null, [], DURING)).toEqual({ campaign: null });
  });

  it("carries only the public fields, with prices in whole rupees", () => {
    const feed = buildGiftFeed(
      OPEN,
      [{ ...publicWish("abcd2345"), childName: "Asha Example" } as never],
      DURING
    );
    expect(feed).toEqual({
      campaign: {
        closesAt: "2027-01-20T00:00:00.000Z",
        handoverDates: ["2027-01-24"],
        opensAt: "2027-01-01T00:00:00.000Z",
        results: null,
        slug: "gift-a-smile-2027",
        status: "open",
        title: "Gift a Smile 2027",
      },
      wishes: [
        {
          age: 7,
          id: "abcd2345",
          item: "Badminton set",
          neighbourhood: "Bellandur, Bengaluru",
          price: 600,
        },
      ],
    });
  });

  it("returns no wishes for a draft, or before the opening time", () => {
    const wishes = [publicWish("abcd2345")];
    expect(
      buildGiftFeed({ ...OPEN, status: "draft" }, wishes, DURING)
    ).toMatchObject({ campaign: { status: "draft" }, wishes: [] });
    expect(buildGiftFeed(OPEN, wishes, OPEN.opensAt - 1)).toMatchObject({
      campaign: { status: "draft" },
      wishes: [],
    });
  });

  it("keeps funded wishes in the feed and shows closed from the closing time", () => {
    const feed = buildGiftFeed(
      OPEN,
      [publicWish("abcd2345", "funded")],
      OPEN.closesAt
    );
    expect(feed).toMatchObject({
      campaign: { status: "closed" },
      wishes: [{ id: "abcd2345" }],
    });
  });
});

describe("buildGiftStatus", () => {
  it("splits wishes into available, held and everything past them", () => {
    const status = buildGiftStatus(
      OPEN,
      [
        publicWish("aaaaaaa2"),
        publicWish("bbbbbbb2", "held"),
        publicWish("ccccccc2", "funded"),
        publicWish("ddddddd2", "covered"),
        publicWish("eeeeeee2", "bought"),
      ],
      DURING
    );
    expect(status).toEqual({
      counts: { available: 1, funded: 3, total: 5 },
      funded: ["ccccccc2", "ddddddd2", "eeeeeee2"],
      status: "open",
      unavailable: ["bbbbbbb2"],
    });
  });

  it("says nothing about wishes while the campaign is a draft or missing", () => {
    const empty = {
      counts: { available: 0, funded: 0, total: 0 },
      funded: [],
      status: "draft",
      unavailable: [],
    };
    expect(buildGiftStatus(null, [], DURING)).toEqual(empty);
    expect(
      buildGiftStatus(OPEN, [publicWish("aaaaaaa2")], OPEN.opensAt - 1)
    ).toEqual(empty);
  });
});

describe("giftCorsOrigin", () => {
  const site = "https://proudindian.ngo";

  it("allows only the website origin in production", () => {
    expect(giftCorsOrigin(site, site, false)).toBe(site);
    expect(giftCorsOrigin("https://evil.example", site, false)).toBeNull();
    expect(giftCorsOrigin("http://localhost:4321", site, false)).toBeNull();
    expect(giftCorsOrigin(null, site, false)).toBeNull();
  });

  it("also allows localhost on any port in development", () => {
    expect(giftCorsOrigin("http://localhost:4321", site, true)).toBe(
      "http://localhost:4321"
    );
    expect(giftCorsOrigin("http://127.0.0.1:3000", site, true)).toBe(
      "http://127.0.0.1:3000"
    );
    expect(
      giftCorsOrigin("http://localhost.evil.example", site, true)
    ).toBeNull();
  });
});

describe("settleBasketWishes", () => {
  const mine = "basket-a";
  const wish = (
    wishId: string,
    state: "available" | "funded" | "held",
    basketId: string | null,
    withdrawn = false
  ) => ({ basketId, pricePaise: 60_000, state, wishId, withdrawn });

  it("funds wishes still held for the basket and ones free again", () => {
    expect(
      settleBasketWishes(mine, [
        wish("w1", "held", mine),
        wish("w2", "available", null),
      ])
    ).toEqual({
      funded: ["w1", "w2"],
      refundPaise: 0,
      refunded: [],
      status: "paid",
    });
  });

  it("refunds a wish someone else holds or funded, as a partial refund", () => {
    expect(
      settleBasketWishes(mine, [
        wish("w1", "held", mine),
        wish("w2", "held", "basket-b"),
        wish("w3", "funded", "basket-b"),
      ])
    ).toEqual({
      funded: ["w1"],
      refundPaise: 120_000,
      refunded: ["w2", "w3"],
      status: "partly_refunded",
    });
  });

  it("refunds in full when every wish was taken or withdrawn", () => {
    expect(
      settleBasketWishes(mine, [
        wish("w1", "funded", "basket-b"),
        wish("w2", "available", null, true),
      ])
    ).toMatchObject({ funded: [], refundPaise: 120_000, status: "refunded" });
  });
});

describe("giftMarkers", () => {
  const raw = {
    "gift.basket": "gas_1",
    "gift.notice_version": "2026-12-19",
    "gift.programme_id": "",
  };

  it("reads whether the donor asked for the 80G receipt", () => {
    expect(giftMarkers({ ...raw, "gift.wants_80g": "yes" })?.wants80g).toBe(
      true
    );
    expect(giftMarkers({ ...raw, "gift.wants_80g": "no" })?.wants80g).toBe(
      false
    );
  });

  it("leaves the 80G choice open for a payment staged without it", () => {
    expect(giftMarkers(raw)).toEqual({
      noticeVersion: "2026-12-19",
      orderRef: "gas_1",
      programmeId: null,
      wants80g: null,
    });
  });

  it("is null for any other payment", () => {
    expect(giftMarkers({ email: "a@example.com" })).toBeNull();
  });
});

describe("giftSignOff", () => {
  it("uses the first name, the donor's own words, or A friend", () => {
    expect(giftSignOff("first_name", "  Kavya Example ", null)).toBe("Kavya");
    expect(giftSignOff("custom", "Kavya Example", " The Example family ")).toBe(
      "The Example family"
    );
    expect(giftSignOff("custom", "Kavya Example", " ")).toBe("A friend");
    expect(giftSignOff("friend", "Kavya Example", null)).toBe("A friend");
  });
});

describe("giftNoticeCoversHandoverNote", () => {
  it("counts only notices published after the wording was added", () => {
    expect(giftNoticeCoversHandoverNote("2026-12-10")).toBe(false);
    expect(giftNoticeCoversHandoverNote("2026-12")).toBe(false);
    expect(giftNoticeCoversHandoverNote("v2")).toBe(false);
    expect(giftNoticeCoversHandoverNote("2026-12-11")).toBe(true);
    expect(giftNoticeCoversHandoverNote("2027-01-05")).toBe(true);
  });
});

describe("buildGiftDonorMessage", () => {
  const child = {
    age: 7,
    item: "Badminton set",
    neighbourhood: "Bellandur, Bengaluru",
    pricePaise: 60_000,
  };

  it("confirms the wishes funded, as notes with a total, and mentions the receipt when asked for", () => {
    const message = buildGiftDonorMessage({
      funded: [child, { ...child, age: 11 }],
      refunded: [],
      wants80g: true,
    });
    expect(message.subject).toBe("Thank you for 2 gifts with Gift a Smile");
    expect(message.heading).toBe("Thank you. 2 wishes are on the way.");
    expect(message.lists).toEqual([
      {
        title: "Wishes you funded",
        total: "₹1,200.00",
        wishes: [
          {
            child: "A 7-year-old in Bellandur, Bengaluru",
            item: "Badminton set",
            price: "₹600.00",
          },
          {
            child: "An 11-year-old in Bellandur, Bengaluru",
            item: "Badminton set",
            price: "₹600.00",
          },
        ],
      },
    ]);
    expect(message.paragraphs.join(" ")).toContain("₹1,200.00");
    expect(message.paragraphs.join(" ")).toContain("80G receipt");
  });

  it("says which wish was taken, the refund and how long it takes", () => {
    const message = buildGiftDonorMessage({
      funded: [child],
      refunded: [{ ...child, age: 8 }],
      wants80g: false,
    });
    expect(message.subject).toBe(
      "One of your Gift a Smile wishes was already taken"
    );
    expect(message.lists.map((list) => list.title)).toEqual([
      "Wishes you funded",
      "Already taken, refunded",
    ]);
    expect(message.lists[1]?.wishes[0]?.child).toBe(
      "An 8-year-old in Bellandur, Bengaluru"
    );
    // One wish needs no total repeating its price.
    expect(message.lists[1]?.total).toBeUndefined();
    const body = message.paragraphs.join(" ");
    expect(body).toContain("₹600.00 is being refunded");
    expect(body).toContain("5 to 7 working days");
    // Every donor is receipted; only one who asked gets the 80G line.
    expect(body).toContain("Your receipt will follow in a separate email");
    expect(body).not.toContain("80G");
  });

  it("offers the way out of the handover note as a link, only when given one", () => {
    const base = { funded: [child], refunded: [], wants80g: false };
    expect(buildGiftDonorMessage(base).note).toBeNull();
    const message = buildGiftDonorMessage({
      ...base,
      handoverNoteOptOutUrl: "https://dash.example/opt-out",
    });
    expect(message.note?.url).toBe("https://dash.example/opt-out");
    expect(message.note?.text).toContain("After the handover");
    expect(message.paragraphs.join(" ")).not.toContain("https://");
  });

  it("covers a full refund without thanking for a gift", () => {
    const message = buildGiftDonorMessage({
      funded: [],
      refunded: [child],
      wants80g: true,
    });
    expect(message.subject).toBe("Your Gift a Smile wish was already taken");
    expect(message.paragraphs.join(" ")).toContain("refunded in full");
    expect(message.paragraphs.join(" ")).not.toContain("80G receipt");
  });
});

describe("flagGiftMessage", () => {
  it("passes ordinary words", () => {
    expect(
      flagGiftMessage("Enjoy your new bag! Study well in class 4.")
    ).toEqual([]);
  });

  it("flags phone numbers, links, emails and social handles", () => {
    expect(flagGiftMessage("Call me on 98450 12345")).toEqual(["phone"]);
    expect(flagGiftMessage("+91-9845012345")).toEqual(["phone"]);
    expect(flagGiftMessage("see example.com/hello")).toEqual(["link"]);
    expect(flagGiftMessage("https://t.co/x")).toEqual(["link"]);
    expect(flagGiftMessage("write to kavya@example.com")).toEqual(["email"]);
    expect(flagGiftMessage("find me @kavya_e on insta")).toEqual(["handle"]);
    expect(
      flagGiftMessage("www.example.com or 9845012345 or @kavya").sort()
    ).toEqual(["handle", "link", "phone"]);
  });
});

describe("giftCardFor", () => {
  const funded = {
    cardText: null,
    donorName: "Kavya Example",
    firstName: "Asha",
    messageStatus: "none" as const,
    paidByDonor: true,
    signOffKind: "first_name" as const,
    signOffText: null,
  };

  it("prints approved or edited words with the donor's sign-off", () => {
    expect(
      giftCardFor({ ...funded, cardText: "Enjoy!", messageStatus: "approved" })
    ).toEqual({ firstName: "Asha", signOff: "Kavya", text: "Enjoy!" });
    expect(
      giftCardFor({ ...funded, cardText: "Edited.", messageStatus: "edited" })
    ).toMatchObject({ text: "Edited." });
  });

  it("falls back to the standard greeting for no, pending or dropped words", () => {
    for (const messageStatus of ["none", "pending", "dropped"] as const) {
      expect(
        giftCardFor({ ...funded, cardText: "ignored", messageStatus })
      ).toEqual({
        firstName: "Asha",
        signOff: "Kavya",
        text: GIFT_STANDARD_GREETING,
      });
    }
  });

  it("prints a typed sign-off only on an approved or edited line", () => {
    const typed = {
      ...funded,
      signOffKind: "custom" as const,
      signOffText: "The Example family",
    };
    for (const messageStatus of ["approved", "edited"] as const) {
      expect(giftCardFor({ ...typed, messageStatus }).signOff).toBe(
        "The Example family"
      );
    }
    for (const messageStatus of ["none", "pending", "dropped"] as const) {
      expect(giftCardFor({ ...typed, messageStatus }).signOff).toBe("A friend");
    }
    // Approving a line with no Message prints the greeting under the sign-off.
    expect(giftCardFor({ ...typed, messageStatus: "approved" }).text).toBe(
      GIFT_STANDARD_GREETING
    );
  });

  it("signs a Covered wish as Proud Indian", () => {
    expect(
      giftCardFor({
        ...funded,
        donorName: null,
        paidByDonor: false,
        signOffKind: null,
      })
    ).toEqual({
      firstName: "Asha",
      signOff: "Proud Indian",
      text: GIFT_STANDARD_GREETING,
    });
  });
});

describe("a company's Block", () => {
  const base = {
    cardText: null,
    donorName: null,
    firstName: "Asha",
    messageStatus: "none" as const,
    paidByDonor: false,
    signOffKind: null,
    signOffText: null,
  };
  it("prints the approved company greeting, signed by the company", () => {
    expect(
      giftCardFor({
        ...base,
        company: { greeting: "With love from all of us.", name: "Sample Ltd" },
      })
    ).toEqual({
      firstName: "Asha",
      signOff: "Sample Ltd",
      text: "With love from all of us.",
    });
  });
  it("prints the standard greeting until a greeting is approved", () => {
    expect(
      giftCardFor({ ...base, company: { greeting: null, name: "Sample Ltd" } })
    ).toEqual({
      firstName: "Asha",
      signOff: "Sample Ltd",
      text: GIFT_STANDARD_GREETING,
    });
  });
  it("counts in the results apart from donors and general funds", () => {
    const wish = {
      neighbourhood: "Bellandur, Bengaluru",
      paidByDonor: false,
      state: "handed_over" as const,
    };
    expect(
      buildGiftResults([wish, { ...wish, viaCompany: true }], [])
    ).toMatchObject({ byCompanies: 1, byDonors: 0, covered: 1, granted: 2 });
  });
});

describe("fundraiserSlugBase", () => {
  it("makes a short lowercase slug from the title", () => {
    expect(fundraiserSlugBase("  Asha's Birthday Wishes! ")).toBe(
      "ashas-birthday-wishes"
    );
    expect(fundraiserSlugBase("a".repeat(80))).toHaveLength(40);
  });
  it("falls back when the title has no latin letters or digits", () => {
    expect(fundraiserSlugBase("நன்றி")).toBe("fundraiser");
  });
});

describe("buildFundraiserContributors", () => {
  it("shows first names or A friend, with Wish counts and no amounts", () => {
    expect(
      buildFundraiserContributors([
        { donorName: "Kavya Example", showAs: "first_name", wishes: 1 },
        { donorName: "Ravi Sample", showAs: "friend", wishes: 3 },
        { donorName: "Meera Fixture", showAs: null, wishes: 2 },
        // Refunded in full: nothing funded, so not listed.
        { donorName: "Dev Fixture", showAs: "first_name", wishes: 0 },
      ])
    ).toEqual([
      { name: "A friend", wishes: 3 },
      { name: "A friend", wishes: 2 },
      { name: "Kavya", wishes: 1 },
    ]);
  });
});

describe("publicFundraiserStatus", () => {
  it("shows only approved Fundraisers", () => {
    expect(publicFundraiserStatus("unconfirmed")).toBeNull();
    expect(publicFundraiserStatus("pending")).toBeNull();
    expect(publicFundraiserStatus("live")).toBe("live");
    expect(publicFundraiserStatus("closed")).toBe("closed");
  });
});

describe("buildGiftResults", () => {
  it("counts a Wish funded through a Fundraiser apart from other donors", () => {
    const wish = {
      neighbourhood: "Bellandur, Bengaluru",
      paidByDonor: true,
      state: "handed_over" as const,
    };
    expect(
      buildGiftResults(
        [
          wish,
          { ...wish, viaFundraiser: true },
          { ...wish, paidByDonor: false },
        ],
        []
      )
    ).toMatchObject({ byDonors: 1, byFundraisers: 1, covered: 1, granted: 3 });
  });

  it("counts handed-over wishes by who paid", () => {
    expect(
      buildGiftResults(
        [
          {
            neighbourhood: "Bellandur, Bengaluru",
            paidByDonor: true,
            state: "handed_over",
          },
          {
            neighbourhood: "Bellandur, Bengaluru",
            paidByDonor: false,
            state: "handed_over",
          },
          {
            neighbourhood: "HSR Layout, Bengaluru",
            paidByDonor: true,
            state: "handed_over",
          },
          {
            neighbourhood: "Whitefield, Bengaluru",
            paidByDonor: true,
            state: "bought",
          },
        ],
        [{ alt: "Children with their gifts", url: "https://example.com/a.jpg" }]
      )
    ).toEqual({
      byCompanies: 0,
      byDonors: 2,
      byFundraisers: 0,
      covered: 1,
      granted: 3,
      neighbourhoods: ["Bellandur, Bengaluru", "HSR Layout, Bengaluru"],
      photos: [
        { alt: "Children with their gifts", url: "https://example.com/a.jpg" },
      ],
    });
  });
});
