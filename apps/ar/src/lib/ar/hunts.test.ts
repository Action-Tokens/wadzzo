import { describe, expect, it, vi } from "vitest";

vi.mock("~/utils/api", () => ({ api: {} }));

import type { ArPin } from "@wadzzo/ar-core/ar/types";

import {
  activeHunt,
  huntsHere,
  insideHunt,
  nextSpot,
  piecesInAr,
  pinsInCamera,
  pinsInSight,
  waitingSpots,
  waitingStatus,
  type FanHunt,
} from "./hunts";

const RUN = { startedAt: "2026-12-21T00:00:00Z", completedAt: null };

/** A hunt of three spots going east from (lat, 0), `done` of them found. */
function hunt(
  id: string,
  over: {
    lat?: number;
    done?: number;
    run?: FanHunt["run"];
    ended?: boolean;
    /** Spots found, by position (any order); `done` counts the first ones. */
    found?: number[];
    order?: "ORDERED" | "ANY";
  } = {},
) {
  const { lat = 0, done = 0, run = RUN, ended = false, order = "ORDERED" } = over;
  const found = over.found ?? [1, 2, 3].filter((p) => p <= done);
  return {
    id,
    ended,
    run,
    order,
    bounds: { minLat: lat, maxLat: lat, minLng: 0, maxLng: 0.004 },
    spots: [1, 2, 3].map((position) => ({
      position,
      pinId: `${id}-${position}`,
      lat,
      lng: position * 0.001,
      done: found.includes(position),
      unavailable: false,
      lockReason:
        order === "ORDERED" && position > done + 1 ? `Collect spot ${done + 1} first` : null,
    })),
    progress: {
      done: found.length,
      total: 3,
      next: found.length < 3 ? done + 1 : null,
      complete: found.length === 3,
    },
  } as unknown as FanHunt;
}

const HERE = { lat: 0, lng: 0 };

describe("the spot to find next", () => {
  it("is the first one not found, and none when all are", () => {
    expect(nextSpot(hunt("a", { done: 1 }))?.position).toBe(2);
    expect(nextSpot(hunt("a", { done: 3 }))).toBeNull();
  });
});

describe("a hunt fans may collect in any order", () => {
  const any = (found: number[] = []) => hunt("a", { order: "ANY", found });

  it("offers every spot not found yet in the camera view", () => {
    const { pieces, hidden } = piecesInAr([any([2])]);
    expect([...pieces.keys()].sort()).toEqual(["a-1", "a-3"]);
    expect([...hidden]).toEqual(["a-2"]);
  });

  it("points to the nearest spot not found yet", () => {
    // Spots stand at lng 0.001, 0.002 and 0.003: from 0.0029 the third is nearest.
    expect(nextSpot(any(), { lat: 0, lng: 0.0029 })?.position).toBe(3);
    expect(nextSpot(any([3]), { lat: 0, lng: 0.0029 })?.position).toBe(2);
    expect(nextSpot(any([1, 2, 3]), HERE)).toBeNull();
  });

  it("holds back none of its spots on the map", () => {
    const pin = (id: string) => ({ id, hunt: { id: "a" } }) as unknown as ArPin;
    const { pieces } = piecesInAr([any([2])]);
    expect([...waitingSpots([pin("a-1"), pin("a-3")], pieces)]).toEqual([]);
  });
});

describe("the hunt the camera view shows", () => {
  it("is a hunt you joined, haven't finished, and are standing in", () => {
    expect(activeHunt([hunt("a")], HERE, null)?.id).toBe("a");
    expect(activeHunt([hunt("a", { run: null })], HERE, null)).toBeNull();
    expect(activeHunt([hunt("a", { done: 3 })], HERE, null)).toBeNull();
    expect(activeHunt([hunt("a", { ended: true })], HERE, null)).toBeNull();
    expect(activeHunt([hunt("a", { lat: 1 })], HERE, null)).toBeNull();
    expect(activeHunt([hunt("a")], null, null)).toBeNull();
  });

  it("is the one you opened last when you are in two, else the nearer next spot", () => {
    const two = [hunt("far", { done: 2 }), hunt("near")];
    expect(activeHunt(two, HERE, "far")?.id).toBe("far");
    expect(activeHunt(two, HERE, null)?.id).toBe("near");
    expect(activeHunt(two, HERE, "gone")?.id).toBe("near");
    expect(huntsHere([...two, hunt("not joined", { run: null })], HERE)).toHaveLength(2);
  });

  it("still counts just outside the edge of the hunt", () => {
    expect(insideHunt(hunt("a"), { lat: 0.0015, lng: 0 })).toBe(true);
    expect(insideHunt(hunt("a"), { lat: 0.01, lng: 0 })).toBe(false);
  });
});

describe("hunt spots in the camera view", () => {
  it("shows only the next spot, as its piece of the puzzle", () => {
    const { pieces, hidden } = piecesInAr([hunt("a", { done: 1 })]);
    expect([...pieces.keys()]).toEqual(["a-2"]);
    expect(pieces.get("a-2")).toMatchObject({ index: 1, count: 3, joined: true });
    expect([...hidden].sort()).toEqual(["a-1", "a-3"]);
  });

  it("shows the first piece to a fan who hasn't joined, and nothing of an ended hunt", () => {
    const { pieces } = piecesInAr([hunt("a", { run: null })]);
    expect([...pieces.keys()]).toEqual(["a-1"]);
    expect(pieces.get("a-1")?.joined).toBe(false);
    const over = piecesInAr([hunt("b", { ended: true })]);
    expect(over.pieces.size).toBe(0);
    expect(over.hidden.size).toBe(3);
  });
});

describe("the pins the camera view draws", () => {
  const pin = (id: string, over: Partial<ArPin> = {}) =>
    ({ id, locked: false, collected: false, hunt: null, ...over }) as ArPin;
  const SPOT = { id: "a", title: "Hunt", position: 1, total: 3 };
  const none = { pieces: new Map(), hidden: new Set<string>() };

  it("never draws a hunt spot as a coin, even before the hunts have loaded", () => {
    const spot = pin("s", { hunt: SPOT });
    const drop = pin("d");
    const shown = pinsInCamera({
      discovery: [spot, drop],
      all: [spot, drop],
      focusPinId: null,
      ...none,
    });
    expect(shown.map((p) => p.id)).toEqual(["d"]);
  });

  it("draws a hunt's next spot once its piece is known, whatever the filters", () => {
    const { pieces, hidden } = piecesInAr([hunt("a", { done: 1 })]);
    const all = [1, 2, 3].map((n) => pin(`a-${n}`, { hunt: { ...SPOT, position: n } }));
    const shown = pinsInCamera({ discovery: [], all, focusPinId: null, pieces, hidden });
    expect(shown.map((p) => p.id)).toEqual(["a-2"]);
  });

  it("revisits a found hunt spot as its piece, and never draws one not reached yet", () => {
    const h = hunt("a", { done: 1 });
    const all = [1, 2, 3].map((n) =>
      pin(`a-${n}`, { hunt: { ...SPOT, position: n }, collected: n === 1 }),
    );
    const camera = (focusPinId: string) =>
      pinsInCamera({ discovery: all, all, focusPinId, ...piecesInAr([h], focusPinId) });
    // A found spot, opened from the collection: its piece, not a coin.
    const found = piecesInAr([h], "a-1");
    expect(found.pieces.get("a-1")?.index).toBe(0);
    expect(camera("a-1").map((p) => p.id)).toEqual(["a-1", "a-2"]);
    // A spot further on, asked for by a link: still only the next spot shows.
    expect(camera("a-3").map((p) => p.id)).toEqual(["a-2"]);
    // Before the hunts have loaded, a hunt spot asked for shows nothing at all.
    expect(pinsInCamera({ discovery: all, all, focusPinId: "a-3", ...none })).toEqual([]);
  });
});

describe("how far the camera view sees", () => {
  const M = 1 / 111_195;
  const at = (id: string, metres: number) => ({ id, lat: metres * M, lng: 0 }) as ArPin;
  const pins = [at("near", 20), at("edge", 99), at("past", 102), at("abroad", 5_000_000)];
  const ids = (found: ArPin[]) => found.map((p) => p.id);

  it("shows pins within 100 m and no others", () => {
    expect(ids(pinsInSight(pins, { lat: 0, lng: 0 }, null))).toEqual(["near", "edge"]);
    expect(pinsInSight(pins, null, null)).toEqual([]);
  });

  it("lets one it shows go only well past the edge, so it doesn't blink there", () => {
    const shown = new Set(["edge", "past"]);
    expect(ids(pinsInSight(pins, { lat: 0, lng: 0 }, null, shown))).toEqual([
      "near",
      "edge",
      "past",
    ]);
    expect(ids(pinsInSight(pins, { lat: -30 * M, lng: 0 }, null, shown))).toEqual(["near"]);
  });

  it("shows the one pin asked for from anywhere", () => {
    expect(ids(pinsInSight(pins, null, "abroad"))).toEqual(["abroad"]);
  });
});

describe("hunt spots on the map", () => {
  const pin = (id: string, hunt: ArPin["hunt"] = null) => ({ id, hunt }) as ArPin;
  const SPOT = { id: "a", title: "Hunt", position: 1, total: 3 };

  it("holds back every hunt spot but your next one: no buzz, no 'in range', no auto-collect", () => {
    const pins = [pin("drop"), ...[1, 2, 3].map((n) => pin(`a-${n}`, { ...SPOT, position: n }))];
    const { pieces } = piecesInAr([hunt("a", { done: 1 })]);
    expect([...waitingSpots(pins, pieces)].sort()).toEqual(["a-1", "a-3"]);
    // Hunts not loaded yet: no hunt spot is offered.
    expect([...waitingSpots(pins, new Map())].sort()).toEqual(["a-1", "a-2", "a-3"]);
  });

  it("shows a spot not reached yet as locked, and a found one as found", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const spot = { remaining: 5, endsAt: future, locked: false, collected: false } as ArPin;
    expect(waitingStatus(spot)).toBe("locked");
    expect(waitingStatus({ ...spot, collected: true })).toBe("collected");
  });
});
