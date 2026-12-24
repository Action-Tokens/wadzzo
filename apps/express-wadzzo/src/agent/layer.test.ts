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

  it("the brand's chat makes changes on cards, and sends to a page only when there is no card", () => {
    const p = systemPrompt(brand, undefined, { area: "map", layer: null, engine: true });
    expect(p).toMatch(/open_page only when find_actions finds nothing/);
    expect(p).toMatch(/ask_user/);
    expect(p).not.toMatch(/needs their wallet[^.\n]*open_page/);
  });

  it("the brand's chat sends, ends, copies and deletes hunts with its portal functions", () => {
    const p = systemPrompt(brand, undefined, { area: "map", layer: null, engine: true });
    expect(p).toMatch(/copy[^\n]*find_hunts[^\n]*find_actions/i);
  });

  it("the brand's chat leaves a change's questions to the chat itself", () => {
    const p = systemPrompt(brand, undefined, { area: "map", layer: null, engine: true });
    expect(p).toMatch(/don't ask (for )?the card's (boxes|questions) yourself/i);
    expect(p).toMatch(/one short line/i);
    expect(p).toMatch(/never (call )?ask_user for a (portal )?change's details/i);
  });

  it("the brand's chat tells a post (for followers) from an announcement (on the map)", () => {
    const p = systemPrompt(brand, undefined, { area: "map", layer: null, engine: true });
    expect(p).toMatch(/"post"[^\n]*followers[^\n]*find_actions[^\n]*announcement/i);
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

describe("an admin chatting for a brand", () => {
  const admin = () =>
    systemPrompt(brand, undefined, { area: "map", layer: null, engine: true, admin: true });

  it("is told it acts for the brand, with no portal pages to send anyone to", () => {
    const p = admin();
    expect(p).toMatch(/admin[^\n]*for this brand/i);
    expect(p).not.toContain("open_page");
  });

  it("is told the platform pays for a new store item, with no wallet", () => {
    expect(admin()).toMatch(/platform pays/i);
    expect(admin()).not.toMatch(/asks their wallet/);
  });
});

describe("every chat's replies", () => {
  it("keep a pin's name the person asked for", () => {
    const p = systemPrompt(brand, undefined, { area: "map", layer: null, engine: false });
    expect(p).toMatch(/names a pin[^\n]*propose_pins `names`/);
  });

  it("never show the names of its tools", () => {
    for (const engine of [true, false])
      expect(systemPrompt(brand, undefined, { area: "map", layer: null, engine })).toMatch(
        /never (write|mention) (the )?names of (your )?tools/i,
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
