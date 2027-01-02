import { describe, expect, it } from "vitest";

import { huntLabelSize, huntLabels, huntSections, uprightAngle, paperLayout, pictureKey, type HuntDrawing } from "../hunt-paper";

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

describe("paperLayout: the fan on the map", () => {
  const p = paperLayout(input);

  it("puts someone standing at a spot on that spot", () => {
    spots.forEach((s, i) => {
      expect(p.place(s)[0]).toBeCloseTo(p.spots[i]![0], 9);
      expect(p.place(s)[1]).toBeCloseTo(p.spots[i]![1], 9);
    });
  });

  it("knows how long a metre is", () => {
    const east100 = {
      lat: start.lat,
      lng: start.lng + 100 / (111_320 * Math.cos((start.lat * Math.PI) / 180)),
    };
    expect(p.place(east100)[0] - p.start[0]).toBeCloseTo(100 * p.perMetre, 6);
  });

  it("puts someone far away outside the paper", () => {
    expect(inside(p.place({ lat: start.lat + 1, lng: start.lng }))).toBe(false);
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

describe("where a hunt's title goes on the map", () => {
  const spots = [
    { lat: 10, lng: 20 },
    { lat: 10, lng: 20.004 },
    { lat: 10.004, lng: 20.004 },
  ];
  it("is on every line between two spots, in the middle of each", () => {
    const labels = huntLabels(huntSections(spots[0]!, spots, []), spots);
    // Spot 1 is the start, so the line "to spot 1" has no length and gets no title.
    expect(labels).toHaveLength(2);
    expect(labels[0]!.at.lat).toBeCloseTo(10, 9);
    expect(labels[0]!.at.lng).toBeCloseTo(20.002, 9);
    expect(labels[1]!.at.lat).toBeCloseTo(10.002, 9);
    expect(labels[1]!.at.lng).toBeCloseTo(20.004, 9);
    expect(labels[0]!.metres).toBeGreaterThan(400);
  });
  it("has no name on an older hunt's line from its separate start to spot 1", () => {
    const start = { lat: 9.996, lng: 20 };
    const labels = huntLabels(huntSections(start, spots, []), spots);
    expect(labels).toHaveLength(2);
    expect(labels[0]!.at.lng).toBeCloseTo(20.002, 9);
  });
  it("runs along its line: east is flat, north is straight up", () => {
    const [east, north] = huntLabels(huntSections(spots[0]!, spots, []), spots);
    expect(east!.angle).toBeCloseTo(0, 6);
    expect(north!.angle).toBeCloseTo(-90, 6);
  });
  it("follows a bent line to its middle", () => {
    const [first] = huntLabels(huntSections(spots[0]!, spots, [[0, 0], [0, 0.001]]), spots);
    expect(first!.at.lat).toBeGreaterThan(10);
    expect(first!.at.lng).toBeCloseTo(20.002, 6);
  });
  it("sits on the only spot of a one-spot hunt, and nowhere without spots", () => {
    const one = spots.slice(0, 1);
    expect(huntLabels(huntSections(one[0]!, one, []), one)).toEqual([{ at: one[0], metres: 0, angle: 0 }]);
    expect(huntLabels([], [])).toEqual([]);
  });
});

describe("a hunt's title never reads upside down", () => {
  it("keeps within half a turn: a line going west reads left to right", () => {
    expect(uprightAngle(180, 0)).toBeCloseTo(0);
    expect(uprightAngle(135, 0)).toBeCloseTo(-45);
    expect(uprightAngle(-120, 0)).toBeCloseTo(60);
    expect(uprightAngle(30, 0)).toBeCloseTo(30);
  });
  it("turns with the map: on a map turned 90°, an east line runs up the screen", () => {
    expect(uprightAngle(0, 90)).toBeCloseTo(-90);
    expect(uprightAngle(0, 180)).toBeCloseTo(0);
  });
});

describe("a hunt's title fits its line", () => {
  it("is full size on a long line", () => {
    expect(huntLabelSize(500, 10, 18, "Savar Puzzle Walk")).toEqual({ fontSize: 11, maxWidth: 170 });
  });
  it("shrinks to fit a short line, and never runs past it", () => {
    const { fontSize, maxWidth } = huntLabelSize(98, 10, 17, "Savar Puzzle Walk");
    expect(fontSize).toBeLessThan(11);
    expect(fontSize).toBeGreaterThanOrEqual(8);
    // 98 m at zoom 17 is about 167 px on screen; the pieces at its ends take 52 of them.
    expect(maxWidth).toBeLessThanOrEqual(167 - 52);
  });
  it("stays readable on a line too short for it (cut with an ellipsis)", () => {
    expect(huntLabelSize(5, 10, 14, "Savar Puzzle Walk")).toEqual({ fontSize: 8, maxWidth: 56 });
  });
});
