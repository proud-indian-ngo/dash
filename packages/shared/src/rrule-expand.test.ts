import { describe, expect, it } from "vitest";

import {
  expandSeries,
  findOccurrence,
  firstOccurrenceDateFrom,
  parseRecurrenceRule,
  type RecurrenceRule,
  validateRecurrenceRule,
} from "./rrule-expand";

describe("parseRecurrenceRule", () => {
  it("parses a valid recurrence rule", () => {
    const rule = { exdates: ["2026-04-07"], rrule: "FREQ=WEEKLY;BYDAY=MO" };
    expect(parseRecurrenceRule(rule)).toEqual(rule);
  });
});

describe("expandSeries", () => {
  // Weekly on Mondays, starting 2026-04-06 (Monday) at 10:00 UTC
  const rule: RecurrenceRule = {
    rrule: "FREQ=WEEKLY;BYDAY=MO",
  };
  const seriesStart = Date.UTC(2026, 3, 6, 10, 0); // 2026-04-06T10:00Z
  const seriesEnd = Date.UTC(2026, 3, 6, 12, 0); // 2h duration

  it("expands occurrences within range", () => {
    const rangeStart = Date.UTC(2026, 3, 6, 0, 0);
    const rangeEnd = Date.UTC(2026, 3, 20, 23, 59);

    const result = expandSeries(
      rule,
      seriesStart,
      seriesEnd,
      rangeStart,
      rangeEnd
    );

    expect(result).toHaveLength(3);
    expect(result.map((o) => o.date)).toEqual([
      "2026-04-06",
      "2026-04-13",
      "2026-04-20",
    ]);
  });

  it("preserves duration from series parent", () => {
    const rangeStart = Date.UTC(2026, 3, 6, 0, 0);
    const rangeEnd = Date.UTC(2026, 3, 6, 23, 59);

    const result = expandSeries(
      rule,
      seriesStart,
      seriesEnd,
      rangeStart,
      rangeEnd
    );

    expect(result).toHaveLength(1);
    const [occ] = result;
    if (
      !occ ||
      typeof occ.startTime !== "number" ||
      typeof occ.endTime !== "number"
    ) {
      throw new Error("Expected occurrence with numeric start and end times");
    }
    expect(occ.endTime - occ.startTime).toBe(2 * 60 * 60 * 1000); // 2 hours
  });

  it("excludes exdates from rule", () => {
    const ruleWithExdates: RecurrenceRule = {
      exdates: ["2026-04-13"],
      rrule: "FREQ=WEEKLY;BYDAY=MO",
    };
    const rangeStart = Date.UTC(2026, 3, 6, 0, 0);
    const rangeEnd = Date.UTC(2026, 3, 20, 23, 59);

    const result = expandSeries(
      ruleWithExdates,
      seriesStart,
      seriesEnd,
      rangeStart,
      rangeEnd
    );

    expect(result).toHaveLength(2);
    expect(result.map((o) => o.date)).toEqual(["2026-04-06", "2026-04-20"]);
  });

  it("excludes exception dates (materialized rows)", () => {
    const rangeStart = Date.UTC(2026, 3, 6, 0, 0);
    const rangeEnd = Date.UTC(2026, 3, 20, 23, 59);

    const result = expandSeries(
      rule,
      seriesStart,
      seriesEnd,
      rangeStart,
      rangeEnd,
      new Set(["2026-04-13"])
    );

    expect(result).toHaveLength(2);
    expect(result.map((o) => o.date)).toEqual(["2026-04-06", "2026-04-20"]);
  });

  it("returns empty array for range with no occurrences", () => {
    const rangeStart = Date.UTC(2026, 3, 7, 0, 0); // Tuesday
    const rangeEnd = Date.UTC(2026, 3, 12, 23, 59); // Sunday

    const result = expandSeries(
      rule,
      seriesStart,
      seriesEnd,
      rangeStart,
      rangeEnd
    );

    expect(result).toHaveLength(0);
  });

  it("handles null seriesEnd (no duration)", () => {
    const rangeStart = Date.UTC(2026, 3, 6, 0, 0);
    const rangeEnd = Date.UTC(2026, 3, 6, 23, 59);

    const result = expandSeries(rule, seriesStart, null, rangeStart, rangeEnd);

    expect(result).toHaveLength(1);
    expect(result[0]?.endTime).toBeNull();
  });

  it("excludes dates matching excludeRules", () => {
    // Weekly on Saturdays, starting 2026-04-04 (Saturday) at 10:00 UTC
    // April 2026 Saturdays: 4(1st), 11(2nd), 18(3rd), 25(4th)
    // May 2026 Saturdays: 2(1st), 9(2nd), 16(3rd), 23(4th), 30(5th)
    const satRule: RecurrenceRule = {
      excludeRules: ["FREQ=MONTHLY;BYDAY=SA;BYSETPOS=3"],
      rrule: "FREQ=WEEKLY;BYDAY=SA",
    };
    const satStart = Date.UTC(2026, 3, 4, 10, 0); // 2026-04-04 Saturday
    const satEnd = Date.UTC(2026, 3, 4, 12, 0);
    // Range: April 4 – May 31 2026
    const rangeStart = Date.UTC(2026, 3, 4, 0, 0);
    const rangeEnd = Date.UTC(2026, 4, 31, 23, 59);

    const result = expandSeries(
      satRule,
      satStart,
      satEnd,
      rangeStart,
      rangeEnd
    );

    const dates = result.map((o) => o.date);
    // 3rd Saturdays: Apr 18, May 16 — should be excluded
    expect(dates).not.toContain("2026-04-18");
    expect(dates).not.toContain("2026-05-16");
    // Other Saturdays should still be present
    expect(dates).toContain("2026-04-04");
    expect(dates).toContain("2026-04-11");
    expect(dates).toContain("2026-04-25");
  });

  it("combines multiple excludeRules", () => {
    const satRule: RecurrenceRule = {
      excludeRules: [
        "FREQ=MONTHLY;BYDAY=SA;BYSETPOS=1",
        "FREQ=MONTHLY;BYDAY=SA;BYSETPOS=3",
      ],
      rrule: "FREQ=WEEKLY;BYDAY=SA",
    };
    const satStart = Date.UTC(2026, 3, 4, 10, 0);
    const satEnd = Date.UTC(2026, 3, 4, 12, 0);
    const rangeStart = Date.UTC(2026, 3, 4, 0, 0);
    const rangeEnd = Date.UTC(2026, 3, 30, 23, 59);

    const result = expandSeries(
      satRule,
      satStart,
      satEnd,
      rangeStart,
      rangeEnd
    );

    const dates = result.map((o) => o.date);
    // 1st Saturday Apr 4, 3rd Saturday Apr 18 — both excluded
    expect(dates).not.toContain("2026-04-04");
    expect(dates).not.toContain("2026-04-18");
    // 2nd (Apr 11) and 4th (Apr 25) remain
    expect(dates).toContain("2026-04-11");
    expect(dates).toContain("2026-04-25");
  });

  it("preserves an explicit DTSTART with a normal weekly rule", () => {
    const result = expandSeries(
      {
        rrule:
          "DTSTART:20260406T100000Z\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;COUNT=3",
      },
      seriesStart,
      seriesEnd,
      Date.UTC(2026, 3, 1),
      Date.UTC(2026, 4, 31)
    );

    expect(result.map((occurrence) => occurrence.date)).toEqual([
      "2026-04-06",
      "2026-04-20",
      "2026-05-04",
    ]);
  });

  // Sessions between midnight and 05:30 in India fall on the day before in
  // UTC. Weekdays and skips are India's; the date key stays the UTC date that
  // saved exceptions and exdates already use.
  it("matches weekdays and skips in India time for an early-morning series", () => {
    // Saturday 19 December 2026, 00:30 in India.
    const saturdayEarly = Date.UTC(2026, 11, 18, 19, 0);
    const weekly = expandSeries(
      {
        rrule: "DTSTART:20261218T190000Z\nRRULE:FREQ=WEEKLY;BYDAY=SA;COUNT=2",
      },
      saturdayEarly,
      null,
      Date.UTC(2026, 11, 18),
      Date.UTC(2027, 0, 1)
    );
    expect(weekly).toEqual([
      { date: "2026-12-18", endTime: null, startTime: saturdayEarly },
      {
        date: "2026-12-25",
        endTime: null,
        startTime: Date.UTC(2026, 11, 25, 19, 0),
      },
    ]);

    // Sunday 20 December 2026, midnight in India: the day after the 3rd
    // Saturday, so a "skip 3rd Saturday" rule leaves it alone.
    const sundayMidnight = Date.UTC(2026, 11, 19, 18, 30);
    const monthly = expandSeries(
      {
        excludeRules: ["FREQ=MONTHLY;BYDAY=SA;BYSETPOS=3"],
        rrule: "DTSTART:20261219T183000Z\nRRULE:FREQ=MONTHLY;COUNT=6",
      },
      sundayMidnight,
      null,
      Date.UTC(2026, 11, 18),
      Date.UTC(2027, 0, 15)
    );
    expect(monthly.map((occurrence) => occurrence.startTime)).toEqual([
      sundayMidnight,
    ]);
  });

  it("keeps UNTIL on UTC date keys, where a split puts it", () => {
    // Daily at 00:30 in India; the series was split on 2026-12-20.
    const result = expandSeries(
      { rrule: "FREQ=DAILY;UNTIL=20261219T235959Z" },
      Date.UTC(2026, 11, 17, 19, 0),
      null,
      Date.UTC(2026, 11, 17),
      Date.UTC(2026, 11, 25)
    );
    expect(result.map((occurrence) => occurrence.date)).toEqual([
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
    ]);
  });

  it("skips a 3rd Saturday in India time for an early-morning series", () => {
    // Saturday 19 December 2026, 01:00 in India, daily for three days.
    const thirdSaturday = Date.UTC(2026, 11, 18, 19, 30);
    const result = expandSeries(
      {
        excludeRules: ["FREQ=MONTHLY;BYDAY=SA;BYSETPOS=3"],
        rrule: "FREQ=DAILY;COUNT=3",
      },
      thirdSaturday,
      null,
      Date.UTC(2026, 11, 18),
      Date.UTC(2026, 11, 22)
    );
    expect(result.map((occurrence) => occurrence.date)).toEqual([
      "2026-12-19",
      "2026-12-20",
    ]);
  });

  it("rejects unsafe rules at the expansion boundary", () => {
    const rangeStart = Date.UTC(2026, 3, 6);
    const rangeEnd = Date.UTC(2026, 3, 13);

    expect(() =>
      expandSeries(
        { rrule: "FREQ=SECONDLY" },
        seriesStart,
        seriesEnd,
        rangeStart,
        rangeEnd
      )
    ).toThrow("frequency must be daily or less frequent");
    expect(() =>
      expandSeries(
        { rrule: "FREQ=DAILY;INTERVAL=0" },
        seriesStart,
        seriesEnd,
        rangeStart,
        rangeEnd
      )
    ).toThrow("interval must be a positive integer");
    expect(() =>
      expandSeries(
        { rrule: "FREQ=DAILY;BYHOUR=9,10" },
        seriesStart,
        seriesEnd,
        rangeStart,
        rangeEnd
      )
    ).toThrow("at most one time per date");
    expect(() =>
      expandSeries(
        { rrule: "RRULE:FREQ=WEEKLY\nRRULE:FREQ=DAILY" },
        seriesStart,
        seriesEnd,
        rangeStart,
        rangeEnd
      )
    ).toThrow("exactly one RRULE");
  });

  it("fails explicitly instead of truncating oversized expansions", () => {
    expect(() =>
      expandSeries(
        { rrule: "FREQ=DAILY" },
        Date.UTC(1900, 0, 1),
        null,
        Date.UTC(1900, 0, 1),
        Date.UTC(2100, 0, 1)
      )
    ).toThrow("more than 10000 dates");
  });
});

describe("validateRecurrenceRule", () => {
  it("validates exclusion rules and excluded calendar dates", () => {
    expect(() =>
      validateRecurrenceRule({
        excludeRules: ["FREQ=MINUTELY"],
        rrule: "FREQ=WEEKLY",
      })
    ).toThrow("exclusion rule frequency must be daily or less frequent");
    expect(() =>
      validateRecurrenceRule({
        exdates: ["2026-02-30"],
        rrule: "FREQ=WEEKLY",
      })
    ).toThrow("valid YYYY-MM-DD dates");
  });

  it("rejects a large time multiplier before rule construction", () => {
    const repeated = Array.from({ length: 145 }, () => "0").join(",");
    const rrule = `FREQ=DAILY;BYHOUR=${repeated};BYMINUTE=${repeated};BYSECOND=${repeated}`;

    expect(rrule.length).toBeLessThan(1000);
    expect(() => validateRecurrenceRule({ rrule })).toThrow(
      "at most one time per date"
    );
  });
});

describe("parseRecurrenceRule string storage", () => {
  it("accepts a rule stored as a JSON string", () => {
    expect(parseRecurrenceRule('{"rrule":"FREQ=WEEKLY"}')).toEqual({
      rrule: "FREQ=WEEKLY",
    });
    expect(parseRecurrenceRule("not json")).toBeNull();
    expect(parseRecurrenceRule('"FREQ=WEEKLY"')).toBeNull();
  });
});

describe("findOccurrence", () => {
  // Weekly on Saturdays at 04:30Z from 2026-09-05.
  const start = Date.UTC(2026, 8, 5, 4, 30);
  const rule = { exdates: ["2026-10-17"], rrule: "FREQ=WEEKLY;BYDAY=SA" };

  it("returns the session on a matching date", () => {
    expect(
      findOccurrence(rule, start, start + 7_200_000, "2026-10-10")
    ).toEqual({
      date: "2026-10-10",
      endTime: Date.UTC(2026, 9, 10, 6, 30),
      startTime: Date.UTC(2026, 9, 10, 4, 30),
    });
  });

  it("rejects dates the rule skips or never produces", () => {
    expect(findOccurrence(rule, start, null, "2026-10-17")).toBeNull();
    expect(findOccurrence(rule, start, null, "2026-10-11")).toBeNull();
    expect(findOccurrence(rule, start, null, "2026-08-29")).toBeNull();
    expect(findOccurrence(rule, start, null, "not-a-date")).toBeNull();
  });
});

describe("firstOccurrenceDateFrom", () => {
  const start = Date.UTC(2026, 0, 3, 4, 30);

  it("finds a session however far off", () => {
    expect(
      firstOccurrenceDateFrom(
        { rrule: "FREQ=YEARLY;INTERVAL=11" },
        start,
        Date.UTC(2026, 5, 1)
      )
    ).toBe("2037-01-03");
  });

  it("steps past exdates, exclude rules and skipped dates", () => {
    expect(
      firstOccurrenceDateFrom(
        {
          excludeRules: ["FREQ=MONTHLY;BYDAY=SA;BYSETPOS=4"],
          exdates: ["2026-01-10"],
          rrule: "FREQ=WEEKLY",
        },
        start,
        start + 1,
        new Set(["2026-01-17"])
      )
    ).toBe("2026-01-31");
  });

  it("returns null when every later date is excluded", () => {
    expect(
      firstOccurrenceDateFrom(
        { excludeRules: ["FREQ=WEEKLY"], rrule: "FREQ=WEEKLY" },
        start,
        start
      )
    ).toBeNull();
  });

  it("returns null once the rule ends", () => {
    expect(
      firstOccurrenceDateFrom(
        { exdates: ["2026-01-10"], rrule: "FREQ=WEEKLY;COUNT=2" },
        start,
        start + 1
      )
    ).toBeNull();
  });
});
