import { describe, expect, it } from "vitest";

import {
  activeSeasonalTheme,
  defaultSeasonalThemes,
  newYearGreetingYear,
  parseSeasonalThemes,
  seasonalThemesFromRows,
  validSeasonalThemeDates,
} from "../seasonal-themes";

// Local-time dates, as a visitor's browser sees them.
const on = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe("defaultSeasonalThemes", () => {
  it("uses this December's season", () => {
    expect(defaultSeasonalThemes(true, on(2026, 12, 20))).toEqual({
      christmas: { enabled: true, startsOn: "2026-12-01", endsOn: "2027-01-06" },
      newYear: { enabled: true, startsOn: "2026-12-31", endsOn: "2027-01-07" },
    });
  });

  it("in the first week of January, still means the season that began in December", () => {
    expect(defaultSeasonalThemes(false, on(2027, 1, 3)).christmas.startsOn).toBe("2026-12-01");
  });
});

describe("activeSeasonalTheme", () => {
  const themes = defaultSeasonalThemes(true, on(2026, 12, 1));

  it("shows Christmas in December", () => {
    expect(activeSeasonalTheme(themes, on(2026, 12, 20))).toBe("christmas");
  });

  it("lets the New Year theme win where the two overlap", () => {
    expect(activeSeasonalTheme(themes, on(2026, 12, 31))).toBe("newYear");
    expect(activeSeasonalTheme(themes, on(2027, 1, 5))).toBe("newYear");
  });

  it("shows Christmas in the overlap when New Year is switched off", () => {
    const noNewYear = { ...themes, newYear: { ...themes.newYear, enabled: false } };
    expect(activeSeasonalTheme(noNewYear, on(2027, 1, 2))).toBe("christmas");
  });

  it("includes the last day and nothing after it", () => {
    expect(activeSeasonalTheme(themes, on(2027, 1, 7))).toBe("newYear");
    expect(activeSeasonalTheme(themes, on(2027, 1, 8))).toBeNull();
    expect(activeSeasonalTheme(themes, on(2026, 11, 30))).toBeNull();
  });

  it("shows nothing when switched off or unknown", () => {
    expect(
      activeSeasonalTheme(defaultSeasonalThemes(false, on(2026, 12, 1)), on(2026, 12, 20)),
    ).toBeNull();
    expect(activeSeasonalTheme(null, on(2026, 12, 20))).toBeNull();
  });
});

describe("seasonalThemesFromRows", () => {
  it("fills themes without a row with the defaults and reads DB dates as days", () => {
    const themes = seasonalThemesFromRows(
      [
        {
          theme: "newYear",
          enabled: false,
          startsOn: new Date("2026-12-30T00:00:00Z"),
          endsOn: new Date("2027-01-02T00:00:00Z"),
        },
        { theme: "halloween", enabled: true, startsOn: "2026-10-01", endsOn: "2026-10-31" },
      ],
      true,
      on(2026, 12, 20),
    );
    expect(themes.newYear).toEqual({
      enabled: false,
      startsOn: "2026-12-30",
      endsOn: "2027-01-02",
    });
    expect(themes.christmas).toEqual({
      enabled: true,
      startsOn: "2026-12-01",
      endsOn: "2027-01-06",
    });
  });
});

describe("newYearGreetingYear", () => {
  it("is the year the New Year window ends in", () => {
    expect(newYearGreetingYear(defaultSeasonalThemes(true, on(2026, 12, 1)))).toBe(2027);
  });
});

describe("validSeasonalThemeDates", () => {
  it("wants real days with the end on or after the start", () => {
    expect(
      validSeasonalThemeDates({ enabled: true, startsOn: "2026-12-01", endsOn: "2026-12-01" }),
    ).toBe(true);
    expect(
      validSeasonalThemeDates({ enabled: true, startsOn: "2026-12-02", endsOn: "2026-12-01" }),
    ).toBe(false);
    expect(
      validSeasonalThemeDates({ enabled: true, startsOn: "Dec 1", endsOn: "2026-12-01" }),
    ).toBe(false);
  });
});

describe("parseSeasonalThemes", () => {
  it("accepts the route's answer and refuses anything else", () => {
    const themes = defaultSeasonalThemes(true, on(2026, 12, 1));
    expect(parseSeasonalThemes(JSON.parse(JSON.stringify(themes)))).toEqual(themes);
    expect(parseSeasonalThemes({ christmas: themes.christmas })).toBeNull();
    expect(parseSeasonalThemes("nope")).toBeNull();
  });
});
