import { describe, expect, it } from "vitest";

import { huntSections, paperLayout, pictureKey, type HuntDrawing } from "../hunt-paper";

const start = { lat: 38.978, lng: -76.492 };
const spots = [
  { lat: 38.979, lng: -76.49 },
  { lat: 38.982, lng: -76.488 },
  { lat: 38.977, lng: -76.485 },
];
const bends: [number, number][] = [
  [0, 0],
  [0.0004, 0.0002],
  [0, 0],
];
const drawings: HuntDrawing[] = [{ kind: "ship", at: { lat: 38.976, lng: -76.487 } }];
const input = { title: "The Lost Harbour", start, spots, bends, drawings };
const inside = ([x, y]: [number, number]) => x > 0 && x < 1 && y > 0 && y < 1;

describe("huntSections", () => {
  it("has one line per spot, the first from the start", () => {
    const s = huntSections(start, spots, bends);
    expect(s).toHaveLength(3);
    expect(s[0]).toEqual([
      [start.lng, start.lat],
      [spots[0]!.lng, spots[0]!.lat],
    ]);
  });

  it("bends a line through its midpoint plus the bend", () => {
    const line = huntSections(start, spots, bends)[1]!;
    const middle = line[(line.length - 1) / 2]!;
    expect(middle[0]).toBeCloseTo((spots[0]!.lng + spots[1]!.lng) / 2 + 0.0004, 9);
    expect(middle[1]).toBeCloseTo((spots[0]!.lat + spots[1]!.lat) / 2 + 0.0002, 9);
    expect(line[0]).toEqual([spots[0]!.lng, spots[0]!.lat]);
    expect(line.at(-1)).toEqual([spots[1]!.lng, spots[1]!.lat]);
  });

  it("draws a missing bend as a straight line", () => {
    expect(huntSections(start, spots, [])[2]).toHaveLength(2);
  });
});

describe("paperLayout", () => {
  it("puts everything on the paper, north up and east right", () => {
    const p = paperLayout(input);
    expect(
      [p.start, ...p.spots, ...p.lines.flat(), ...p.drawings.map((d) => d.at)].every(inside),
    ).toBe(true);
    expect(p.spots[1]![1]).toBeLessThan(p.spots[0]![1]);
    expect(p.spots[1]![0]).toBeGreaterThan(p.spots[0]![0]);
  });

  it("is true to scale in both directions", () => {
    // 200 m east and 200 m north of the start.
    const dLat = 200 / 111_320;
    const east = { lat: start.lat, lng: start.lng + dLat / Math.cos((start.lat * Math.PI) / 180) };
    const north = { lat: start.lat + dLat, lng: start.lng };
    const p = paperLayout({ ...input, spots: [east, north], bends: [], drawings: [] });
    // Positions are fractions of a 354 x 600 picture.
    const right = (p.spots[0]![0] - p.start[0]) * 354;
    const up = (p.start[1] - p.spots[1]![1]) * 600;
    expect(right / up).toBeCloseTo(1, 2);
  });

  it("still draws when every point is the same, or the hunt is tiny", () => {
    const p = paperLayout({ ...input, spots: [start, start], bends: [], drawings: [] });
    expect([p.start, ...p.spots].every(inside)).toBe(true);
  });

  it("draws a hunt that crosses the date line in one piece", () => {
    const p = paperLayout({
      ...input,
      start: { lat: 0, lng: 179.999 },
      spots: [
        { lat: 0, lng: -179.999 },
        { lat: 0.001, lng: -179.999 },
      ],
      bends: [],
      drawings: [],
    });
    expect(p.spots[0]![0]).toBeGreaterThan(p.start[0]);
    expect(p.spots.every(inside)).toBe(true);
  });
});

describe("pictureKey", () => {
  const base = pictureKey(input);
  it("changes with anything the picture shows", () => {
    expect(pictureKey({ ...input, title: "Another" })).not.toBe(base);
    expect(pictureKey({ ...input, start: spots[0]! })).not.toBe(base);
    expect(pictureKey({ ...input, spots: [spots[1]!, spots[0]!, spots[2]!] })).not.toBe(base);
    expect(pictureKey({ ...input, bends: [] })).not.toBe(base);
    expect(pictureKey({ ...input, drawings: [] })).not.toBe(base);
    expect(pictureKey({ ...input, drawings: [{ ...drawings[0]!, kind: "tree" }] })).not.toBe(base);
  });
  it("ignores what the picture doesn't show", () => {
    expect(pictureKey({ ...input, extra: 1 } as typeof input)).toBe(base);
    // Saved and read back: the last decimals of a coordinate may differ.
    expect(pictureKey({ ...input, start: { lat: 38.97800000001, lng: -76.492 } })).toBe(base);
  });
});
