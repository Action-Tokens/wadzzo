import { describe, expect, it, vi } from "vitest";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn(), authorizeCredentials: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

import { toMobileTrail } from "../ar/mobile/trail-shape";
import { matchRoute } from "../ar/mobile/routes";
import type { FanHunt } from "../ar/routers/hunts";

const hunt: FanHunt = {
  id: "h1",
  title: "The Lost Harbour",
  description: null,
  coverImage: "https://x/c.jpg",
  mapImage: "https://x/m.jpg",
  map: { start: { lat: 1, lng: 2 }, bends: [], drawings: [], title: "The Lost Harbour" },
  order: "ORDERED",
  path: [],
  distanceMetres: 100,
  estMinutes: 7,
  bounds: { minLat: 0, maxLat: 1, minLng: 0, maxLng: 1 },
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2027-01-01T00:00:00.000Z",
  ended: false,
  brand: { id: "b", name: "Brand", imageUrl: "https://x/b.png" },
  runners: 3,
  spots: [
    {
      position: 1,
      clue: "Look up",
      title: "Clock",
      imageUrl: "https://x/1.png",
      pinId: "L1",
      lat: 1,
      lng: 2,
      done: true,
      unavailable: false,
      lockReason: null,
    },
  ],
  progress: { done: 1, total: 2, next: 2, complete: false },
  run: null,
  reward: null,
};

describe("mobile /trails (kept for installed apps)", () => {
  // The keys the App Store build was made against: never fewer, never renamed.
  it("answers in the shape it always had", () => {
    const t = toMobileTrail(hunt);
    expect(Object.keys(t).sort()).toEqual(
      [
        "id",
        "title",
        "description",
        "coverImage",
        "mode",
        "order",
        "color",
        "path",
        "distanceMetres",
        "estMinutes",
        "layerId",
        "bounds",
        "endDate",
        "brand",
        "runners",
        "stops",
        "progress",
        "run",
        "reward",
      ].sort(),
    );
    expect(t.stops[0]).toEqual({
      position: 1,
      required: true,
      clue: "Look up",
      title: "Clock",
      imageUrl: "https://x/1.png",
      pinId: "L1",
      lat: 1,
      lng: 2,
      autoCollect: false,
      done: true,
      unavailable: false,
      lockReason: null,
    });
    expect(t.progress).toEqual({
      done: 1,
      total: 2,
      requiredDone: 1,
      requiredTotal: 2,
      next: 2,
      complete: false,
    });
    expect(t.order).toBe("ORDERED");
  });

  it("tells the app a hunt fans may collect in any order", () => {
    expect(toMobileTrail({ ...hunt, order: "ANY" }).order).toBe("ANY");
  });

  it.each([
    ["GET", "", "nearby"],
    ["GET", "/mine", "mine"],
    ["GET", "/h1", "get"],
    ["POST", "/h1/start", "start"],
    ["POST", "/h1/claim-reward", "claimReward"],
  ] as const)("%s /trails%s and /hunts%s call the same thing", async (method, tail, name) => {
    const answer =
      name === "nearby" || name === "mine"
        ? [hunt]
        : name === "claimReward"
          ? { pinId: "p", redeemCode: "r" }
          : hunt;
    for (const base of ["/trails", "/hunts"]) {
      const m = matchRoute(method, base + tail);
      if (!m || typeof m === "string") throw new Error(`no route ${base}${tail}`);
      const call = vi.fn(async () => answer);
      const out = await m.route.handler({
        req: new Request("http://x"),
        params: m.params,
        query: {},
        body: {},
        caller: { hunts: { [name]: call } } as never,
        session: { user: { id: `u-${base}` } } as never,
      });
      expect(call).toHaveBeenCalledOnce();
      const first = (Array.isArray(out) ? out[0] : out) as object;
      if (name !== "claimReward") expect("stops" in first).toBe(base === "/trails");
      if (name !== "claimReward") expect("spots" in first).toBe(base === "/hunts");
    }
  });
});
