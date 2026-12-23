import { describe, expect, it } from "vitest";

import {
  huntPicture,
  huntProgress,
  liveChangeProblem,
  orderLockReason,
  plainHuntMap,
  readHuntMap,
  saveHuntSchema,
  submitProblems,
  type ProgressStop,
  type SaveHuntInput,
} from "../hunt";
import { pictureKey } from "@wadzzo/geo/hunt-paper";

const stops = (done: boolean[]): ProgressStop[] =>
  done.map((d, i) => ({ position: i + 1, done: d, required: true }));

const spot = (n: number) => ({
  id: `pin${n}`,
  title: `Spot ${n}`,
  clue: `Look for number ${n}`,
  lat: 38.97 + n / 1000,
  lng: -76.49,
});
const spots = (n: number) => Array.from({ length: n }, (_, i) => spot(i + 1));
const base = {
  title: "The Lost Harbour",
  coverImage: "https://example.com/cover.jpg",
  startDate: "2099-01-01T00:00:00Z",
  endDate: "2099-02-01T00:00:00Z",
  spots: spots(3),
  map: {
    v: 1,
    start: { lat: 38.97, lng: -76.492 },
    bends: [
      [0, 0],
      [0.001, 0],
    ],
    drawings: [],
  },
};
const parse = (over: object = {}) => saveHuntSchema.parse({ ...base, ...over });
/** A hunt that is ready for review: its picture was made from what it holds now. */
const ready = (over: object = {}): SaveHuntInput => {
  const h = parse(over);
  h.mapImage = "https://example.com/map.jpg";
  h.map.pictureOf = pictureKey(huntPicture(h)!);
  return h;
};

describe("saveHuntSchema", () => {
  it("keeps a draft with nothing placed yet", () => {
    const h = saveHuntSchema.parse({
      title: "New hunt",
      startDate: base.startDate,
      endDate: base.endDate,
      spots: [],
      map: { v: 1, start: null, bends: [], drawings: [] },
    });
    expect(h.spots).toEqual([]);
  });

  it("keeps no way of getting around, and doesn't refuse an old app that sends one", () => {
    const h = saveHuntSchema.parse({ ...base, mode: "DRIVE" });
    expect("mode" in h).toBe(false);
  });

  it("refuses a name that doesn't fit on the map", () => {
    expect(saveHuntSchema.safeParse({ ...base, title: "x".repeat(22) }).success).toBe(true);
    expect(saveHuntSchema.safeParse({ ...base, title: "x".repeat(23) }).success).toBe(false);
  });

  it("allows 25 spots and refuses 26", () => {
    expect(saveHuntSchema.safeParse({ ...base, spots: spots(25) }).success).toBe(true);
    expect(saveHuntSchema.safeParse({ ...base, spots: spots(26) }).success).toBe(false);
  });

  it("refuses the same spot twice", () => {
    expect(saveHuntSchema.safeParse({ ...base, spots: [spot(1), spot(1)] }).success).toBe(false);
  });

  it("keeps a puzzle piece drawn on the map, and refuses a drawing it doesn't know", () => {
    const map = (kind: string) => ({ ...base.map, drawings: [{ kind, at: { lat: 10, lng: 20 } }] });
    expect(saveHuntSchema.safeParse({ ...base, map: map("puzzle") }).success).toBe(true);
    expect(saveHuntSchema.safeParse({ ...base, map: map("dragon") }).success).toBe(false);
  });

  it("saves an old hunt with no spot order as in order", () => {
    expect(saveHuntSchema.parse(base).order).toBe("ORDERED");
  });

  it("keeps a hunt fans can collect in any order", () => {
    expect(saveHuntSchema.parse({ ...base, order: "ANY" }).order).toBe("ANY");
  });

  it("refuses a spot order it doesn't know", () => {
    expect(saveHuntSchema.safeParse({ ...base, order: "RANDOM" }).success).toBe(false);
  });

  it("refuses an end before the start", () => {
    expect(saveHuntSchema.safeParse({ ...base, endDate: "2098-01-01T00:00:00Z" }).success).toBe(
      false,
    );
  });
});

describe("submitProblems", () => {
  it("lets a finished hunt through", () => {
    expect(submitProblems(ready())).toEqual([]);
    expect(submitProblems(ready({ spots: spots(2) }))).toEqual([]);
  });

  it("asks for a second spot", () => {
    expect(submitProblems(ready({ spots: spots(1) }))).toEqual(["Add at least 2 spots"]);
  });

  it("asks for a cover", () => {
    expect(submitProblems(ready({ coverImage: null }))).toEqual(["Upload a cover image"]);
  });

  it("names the spots without a clue", () => {
    const h = ready();
    h.spots[1]!.clue = "  ";
    expect(submitProblems(h)).toEqual(["Write a clue for spot 2"]);
    h.spots[2]!.clue = null;
    expect(submitProblems(h)).toEqual(["Write a clue for spots 2 and 3"]);
  });

  it("asks for the map when it was never made", () => {
    const h = ready();
    h.mapImage = null;
    expect(submitProblems(h)).toEqual(["Create the map"]);
  });

  it("asks for the map again when a spot moved after it was made", () => {
    const h = ready();
    h.spots[0]!.lat += 0.001;
    expect(submitProblems(h)).toEqual(["Create the map again: it changed since the last one"]);
  });

  it("refuses an end date that has passed", () => {
    const h = ready({ startDate: "2020-01-01T00:00:00Z", endDate: "2020-02-01T00:00:00Z" });
    expect(submitProblems(h)).toEqual(["Pick an end date in the future"]);
  });
});

describe("liveChangeProblem", () => {
  const live = ready();
  const change = (over: Partial<SaveHuntInput>) => liveChangeProblem(live, { ...live, ...over });

  it("allows new clues, a new description and a later end", () => {
    expect(change({})).toBeNull();
    expect(change({ description: "New words" })).toBeNull();
    expect(change({ endDate: new Date("2099-03-01T00:00:00Z") })).toBeNull();
    expect(change({ spots: live.spots.map((s) => ({ ...s, clue: "Better clue" })) })).toBeNull();
  });

  it("refuses removing a clue", () => {
    expect(change({ spots: live.spots.map((s) => ({ ...s, clue: "" })) })).toMatch(/clue/);
  });

  it("refuses anything that would re-cut a fan's puzzle or move a spot", () => {
    expect(change({ title: "Other" })).toMatch(/live/);
    expect(change({ coverImage: "https://example.com/other.jpg" })).toMatch(/live/);
    expect(change({ spots: live.spots.slice(0, 2) })).toMatch(/live/);
    expect(change({ spots: [...live.spots].reverse() })).toMatch(/live/);
    expect(change({ spots: live.spots.map((s) => ({ ...s, lat: s.lat + 0.01 })) })).toMatch(/live/);
    expect(change({ mapImage: "https://example.com/other.jpg" })).toMatch(/live/);
    expect(change({ startDate: new Date("2098-01-01T00:00:00Z") })).toMatch(/live/);
  });

  it("refuses a new spot order on a live hunt (fans may be halfway)", () => {
    expect(change({ order: "ANY" })).toMatch(/live/);
  });

  it("keeps every spot's pin look, and takes a save that doesn't mention it", () => {
    const star = { shape: "star", fill: "PIN" as const, autoBadge: true };
    const before = ready({ spots: spots(3).map((s) => ({ ...s, look: star })) });
    const save = (look: object | undefined) =>
      liveChangeProblem(before, {
        ...before,
        spots: before.spots.map((s) => ({ ...s, look: look as never })),
      });
    expect(save(star)).toBeNull();
    expect(save(undefined)).toBeNull();
    expect(save({ ...star, shape: "shield" })).toMatch(/live/);
  });

  it("refuses a changed reward", () => {
    expect(change({ reward: { assetId: 1, limit: 5 } })).toMatch(/live/);
  });

  it("refuses an earlier end", () => {
    expect(change({ endDate: new Date("2099-01-15T00:00:00Z") })).toMatch(/later/);
  });
});

describe("readHuntMap", () => {
  it("reads a saved map and shrugs off anything else", () => {
    expect(readHuntMap(parse().map)?.start).toEqual({ lat: 38.97, lng: -76.492 });
    for (const junk of [null, undefined, {}, [], "x", { v: 2 }])
      expect(readHuntMap(junk)).toBeNull();
  });
});

describe("huntProgress", () => {
  it("counts spots and names the next one", () => {
    expect(huntProgress(stops([true, false, false]))).toMatchObject({
      done: 1,
      total: 3,
      next: 2,
      complete: false,
    });
  });
  it("is complete once every spot is collected", () => {
    expect(huntProgress(stops([true, true]))).toMatchObject({ next: null, complete: true });
  });
  it("is never complete with no spots", () => {
    expect(huntProgress([]).complete).toBe(false);
  });
});

describe("orderLockReason", () => {
  it("names the spot to collect first", () => {
    expect(orderLockReason(stops([true, false, false]), 3, "ORDERED")).toBe("Collect spot 2 first");
  });
  it("lets the next spot be collected", () => {
    expect(orderLockReason(stops([true, false, false]), 2, "ORDERED")).toBeNull();
  });
});

describe("a hunt made in the assistant's chat", () => {
  const start = { lat: 23.8, lng: 90.4 };
  const spots = [
    { lat: 23.81, lng: 90.41 },
    { lat: 23.82, lng: 90.42 },
  ];

  it("has straight lines and no drawings", () => {
    expect(plainHuntMap(start, 2)).toEqual({
      v: 1,
      start,
      bends: [
        [0, 0],
        [0, 0],
      ],
      drawings: [],
      pictureOf: null,
    });
  });

  it("matches the picture made of it, so it can go to review", () => {
    const picture = huntPicture({ title: "Park walk", spots, map: plainHuntMap(start, 2) })!;
    const map = plainHuntMap(start, 2, pictureKey(picture));
    const problems = submitProblems({
      title: "Park walk",
      spots: spots.map((s) => ({ ...s, clue: "Near the gate" })),
      map,
      coverImage: "https://x/cover.jpg",
      mapImage: "https://x/map.jpg",
      endDate: new Date(Date.now() + 86_400_000),
    });
    expect(problems).toEqual([]);
  });
});
