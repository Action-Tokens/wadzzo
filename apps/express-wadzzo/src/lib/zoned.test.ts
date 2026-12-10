import { describe, expect, it } from "vitest";

import { endOfDay, isTimeZone, localDay, nextAtHour, startOfDay } from "./zoned";

const CHICAGO = "America/Chicago";

describe("wall-clock times in a time zone", () => {
  it("ends a day at local midnight, in winter and in summer", () => {
    expect(endOfDay("2026-12-13", CHICAGO).toISOString()).toBe("2026-12-14T05:59:59.999Z");
    expect(endOfDay("2026-07-04", CHICAGO).toISOString()).toBe("2026-07-05T04:59:59.999Z");
    expect(endOfDay("2026-12-31", CHICAGO).toISOString()).toBe("2027-01-01T05:59:59.999Z");
  });

  it("starts a day at local midnight", () => {
    expect(startOfDay("2026-12-13", CHICAGO).toISOString()).toBe("2026-12-13T06:00:00.000Z");
    expect(startOfDay("2026-12-13", "Asia/Dhaka").toISOString()).toBe("2026-12-12T18:00:00.000Z");
  });

  it("finds the next run hour: later today, or tomorrow once it has passed", () => {
    // 04:00 in Chicago → 06:00 the same day.
    expect(nextAtHour(new Date("2026-12-10T10:00:00Z"), CHICAGO, 6).toISOString()).toBe(
      "2026-12-10T12:00:00.000Z",
    );
    // 09:00 in Chicago → 06:00 tomorrow.
    expect(nextAtHour(new Date("2026-12-10T15:00:00Z"), CHICAGO, 6).toISOString()).toBe(
      "2026-12-11T12:00:00.000Z",
    );
    // Across the spring daylight-saving change (Mar 8, 2026): 06:00 CDT is 11:00 UTC.
    expect(nextAtHour(new Date("2026-03-07T15:00:00Z"), CHICAGO, 6).toISOString()).toBe(
      "2026-03-08T11:00:00.000Z",
    );
  });

  it("knows today's local date and real time zones", () => {
    expect(localDay(new Date("2026-12-11T03:00:00Z"), CHICAGO)).toBe("2026-12-10");
    expect(isTimeZone(CHICAGO)).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
  });
});
