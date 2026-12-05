import { describe, expect, it } from "vitest";

import { getPlatformBranding } from "../branding";
import {
  formatArea,
  formatDistance,
  formatSpeed,
  metresToShort,
  shortToMetres,
  readUnitsChoice,
  units,
} from "../units";

describe("units", () => {
  it("Clinton County and Wadzzo read feet and miles", () => {
    expect(getPlatformBranding("clintoncounty").units).toBe("imperial");
    expect(getPlatformBranding("wadzzo").units).toBe("imperial");
    expect(units()).toBe("imperial");
    expect(formatDistance(75)).toBe("246 ft");
  });

  it("formats metric distances", () => {
    const metric = { units: "metric" } as const;
    expect(formatDistance(84.3, metric)).toBe("84 m");
    expect(formatDistance(1234, metric)).toBe("1.2 km");
    expect(formatDistance(147, { ...metric, style: "nav" })).toBe("150 m");
    expect(formatDistance(23, { ...metric, style: "nav" })).toBe("25 m");
    expect(formatDistance(12_400, { ...metric, style: "nav" })).toBe("12 km");
    expect(formatDistance(1234, { ...metric, style: "fine" })).toBe("1.23 km");
    expect(formatDistance(Number.NaN)).toBe("—");
  });

  it("formats imperial distances in feet, then miles from a tenth of a mile", () => {
    const imperial = { units: "imperial" } as const;
    expect(formatDistance(75, imperial)).toBe("246 ft");
    expect(formatDistance(150, imperial)).toBe("492 ft");
    expect(formatDistance(200, imperial)).toBe("0.1 mi");
    expect(formatDistance(1609.344, imperial)).toBe("1.0 mi");
    expect(formatDistance(147, { ...imperial, style: "nav" })).toBe("480 ft");
    expect(formatDistance(20_000, { ...imperial, style: "nav" })).toBe("12 mi");
    expect(formatDistance(2000, { ...imperial, style: "fine" })).toBe("1.24 mi");
  });

  it("formats areas and speeds", () => {
    expect(formatArea(1200, { units: "metric" })).toBe("1,200 m²");
    expect(formatArea(30_000, { units: "metric" })).toBe("3.0 ha");
    expect(formatArea(10_000, { units: "imperial" })).toBe("2.5 acres");
    expect(formatArea(100, { units: "imperial" })).toBe("1,076 sq ft");
    expect(formatSpeed(10, { units: "metric" })).toEqual({ value: 36, unit: "km/h" });
    expect(formatSpeed(10, { units: "imperial" })).toEqual({ value: 22, unit: "mph" });
  });

  it("round-trips the radius input unit", () => {
    expect(metresToShort(30.48, { units: "imperial" })).toBeCloseTo(100);
    expect(shortToMetres(100, { units: "imperial" })).toBeCloseTo(30.48);
    expect(shortToMetres(50, { units: "metric" })).toBe(50);
  });

  it("follows the person's choice from the shared cookie", () => {
    const g = globalThis as { document?: { cookie: string } };
    try {
      g.document = { cookie: "a=1; wadzzo-units=metric; b=2" };
      expect(readUnitsChoice()).toBe("metric");
      expect(formatDistance(75)).toBe("75 m");
      g.document = { cookie: "wadzzo-units=nonsense" };
      expect(readUnitsChoice()).toBeNull();
      expect(units()).toBe("imperial");
    } finally {
      delete g.document;
    }
  });
});
