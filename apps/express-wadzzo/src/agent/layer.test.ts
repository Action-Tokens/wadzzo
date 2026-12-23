import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  pinLayer: { findFirst: vi.fn() },
  locationGroup: { count: vi.fn(async () => 3), findMany: vi.fn(async () => []) },
  hotspot: { count: vi.fn(async () => 1), findMany: vi.fn(async () => []) },
  hunt: { count: vi.fn(async () => 2) },
}));
vi.mock("../lib/db", () => ({ db }));

import { loadLayer } from "./context";
import { systemPrompt } from "./prompt";
import { findHotspots, findPins } from "./tools/scope";

const brand = {
  creatorId: "b1",
  platformId: "wadzzo",
  name: "Clinic Co",
  bio: null,
  platformName: "Wadzzo",
  homeArea: null,
  homeAreaSource: null,
  counts: {
    activePins: 0,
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
} as never;

const HOSPITALS = { id: "l1", name: "Hospitals", icon: "Hospital", pins: 3, hotspots: 1, hunts: 2 };

beforeEach(() => vi.clearAllMocks());

describe("the layer the brand is working in", () => {
  it("is loaded with what's in it", async () => {
    db.pinLayer.findFirst.mockResolvedValueOnce({ id: "l1", name: "Hospitals", icon: "Hospital" });
    expect(await loadLayer("b1", "l1")).toEqual(HOSPITALS);
    expect(db.pinLayer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "l1", creatorId: "b1" } }),
    );
  });

  it("is Regular when the layer is gone or not the brand's", async () => {
    db.pinLayer.findFirst.mockResolvedValueOnce(null);
    expect(await loadLayer("b1", "gone")).toBeNull();
    expect(await loadLayer("b1", null)).toBeNull();
  });

  it("is in the prompt, with the rule to stay in it", () => {
    const p = systemPrompt(brand, undefined, { area: "map", layer: HOSPITALS, engine: true });
    expect(p).toContain("Hospitals");
    expect(p).toContain("stay in this layer");
  });

  it("says Regular when there's no layer", () => {
    const p = systemPrompt(brand, undefined, { area: "store", layer: null, engine: true });
    expect(p).toMatch(/Regular/);
    expect(p).toMatch(/store/i);
  });

  it("tells an admin's chat the portal functions aren't here", () => {
    expect(
      systemPrompt(brand, undefined, { area: "map", layer: null, engine: false }),
    ).not.toContain("find_actions");
    expect(systemPrompt(brand, undefined, { area: "map", layer: null, engine: true })).toContain(
      "find_actions",
    );
  });
});

describe("lists stay in the layer", () => {
  const whereOf = (fn: { mock: { calls: unknown[][] } }) =>
    (fn.mock.calls[0]?.[0] as { where: Record<string, unknown> }).where;

  it("pins of one layer, of Regular, or of all layers", async () => {
    await findPins("b1", { limit: 5, layerId: "l1" });
    expect(whereOf(db.locationGroup.findMany)).toMatchObject({ layerId: "l1" });
    vi.clearAllMocks();
    await findPins("b1", { limit: 5, layerId: null });
    expect(whereOf(db.locationGroup.findMany)).toMatchObject({ layerId: null });
    vi.clearAllMocks();
    await findPins("b1", { limit: 5 });
    expect(whereOf(db.locationGroup.findMany)).not.toHaveProperty("layerId");
  });

  it("hotspots too", async () => {
    await findHotspots("b1", { limit: 5, layerId: "l1" });
    expect(whereOf(db.hotspot.findMany)).toMatchObject({ layerId: "l1" });
    vi.clearAllMocks();
    await findHotspots("b1", { limit: 5 });
    expect(whereOf(db.hotspot.findMany)).not.toHaveProperty("layerId");
  });
});
