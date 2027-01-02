import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn(), isJobCancelled: vi.fn() }));

import type { BrandContext } from "./context";
import { systemPrompt } from "./prompt";
import { Run } from "./run";

const brand = {
  creatorId: "a",
  platformId: "wadzzo",
  name: "Alpha",
  bio: null,
  platformName: "Wadzzo",
  homeArea: null,
  homeAreaSource: null,
  counts: {
    activePins: 1,
    upcomingPins: 0,
    expiredPins: 0,
    inReviewPins: 0,
    hotspotsActive: 0,
    hotspotsPaused: 0,
    upcomingEvents: 0,
    announcements: 0,
  },
  pinTypes: {},
  recentPins: [],
  habits: null,
} satisfies BrandContext;
const brands = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta" },
];

describe("a run for several brands", () => {
  const several = new Run("j", brand, "c", { engine: false, admin: true, brands, layerId: null });
  const one = new Run("j", brand, "c", { engine: false, admin: true, brands: [], layerId: null });

  it("looks things up for all of them, in every layer", () => {
    expect(several.owner).toEqual(["a", "b"]);
    expect(several.layerFilter(false)).toBeUndefined();
    expect(one.owner).toBe("a");
    expect(one.layerFilter(false)).toBeNull();
  });

  it("refuses what belongs to one brand", () => {
    expect(() => several.oneBrandOnly("Changing pins")).toThrow(/one brand at a time/);
    expect(() => one.oneBrandOnly("Changing pins")).not.toThrow();
  });
});

describe("the instructions", () => {
  const text = (several: boolean) =>
    systemPrompt(brand, "UTC", {
      area: "map",
      layer: null,
      engine: false,
      admin: true,
      ...(several && { brands }),
    });

  it("name every brand, and say one card makes one copy each", () => {
    expect(text(true)).toContain("2 brands at once: Alpha, Beta");
    expect(text(true)).toContain("one copy per brand");
    expect(text(true)).not.toContain("propose_hunt");
  });

  it("stay as they were for one brand", () => {
    expect(text(false)).toContain("You help ONE brand — Alpha");
    expect(text(false)).toContain('"I want to make a hunt."');
  });
});
