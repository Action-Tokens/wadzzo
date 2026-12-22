import { describe, expect, it } from "vitest";

import { cutPuzzle, PUZZLE_HEIGHT, PUZZLE_WIDTH } from "../puzzle";

type Point = [number, number];
const area = (p: Point[]) =>
  Math.abs(
    p.reduce((sum, [x, y], i) => {
      const [nx, ny] = p[(i + 1) % p.length]!;
      return sum + (x * ny - nx * y) / 2;
    }, 0),
  );
const key = ([x, y]: Point) => `${x.toFixed(3)},${y.toFixed(3)}`;
const counts = Array.from({ length: 24 }, (_, i) => i + 2);

describe("cutPuzzle", () => {
  it.each(counts)("cuts %i pieces that cover the picture with no gap or overlap", (n) => {
    const { pieces } = cutPuzzle(n);
    expect(pieces.map((p) => p.index)).toEqual(Array.from({ length: n }, (_, i) => i));
    const total = pieces.reduce((sum, p) => sum + area(p.outline), 0);
    expect(Math.abs(total - PUZZLE_WIDTH * PUZZLE_HEIGHT)).toBeLessThan(120);
  });

  it.each(counts)("makes neighbours of %i share the very same edge", (n) => {
    // Every line segment inside the picture belongs to exactly two pieces, once in each
    // direction; only the picture's own border belongs to one.
    const seen = new Map<string, number>();
    for (const { outline } of cutPuzzle(n).pieces)
      outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length]!;
        const border =
          (a[0] === b[0] && (a[0] === 0 || a[0] === PUZZLE_WIDTH)) ||
          (a[1] === b[1] && (a[1] === 0 || a[1] === PUZZLE_HEIGHT));
        if (!border) seen.set(`${key(a)}>${key(b)}`, (seen.get(`${key(a)}>${key(b)}`) ?? 0) + 1);
      });
    for (const [edge, times] of seen) {
      expect(times).toBe(1);
      expect(seen.has(edge.split(">").reverse().join(">"))).toBe(true);
    }
  });

  it("fits any number by letting rows differ by a piece", () => {
    expect(cutPuzzle(7).rows).toEqual([3, 4]);
    expect(cutPuzzle(12).rows).toEqual([4, 4, 4]);
  });

  it("keeps every piece inside the picture", () => {
    for (const { box } of cutPuzzle(11).pieces) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(PUZZLE_WIDTH);
      expect(box.y + box.h).toBeLessThanOrEqual(PUZZLE_HEIGHT);
    }
  });

  it("cuts the same number the same way every time", () => {
    expect(cutPuzzle(9)).toEqual(cutPuzzle(9));
  });

  it("gives a whole picture for one piece or a nonsense number", () => {
    for (const n of [1, 0, -3, Number.NaN]) expect(cutPuzzle(n).pieces).toHaveLength(1);
  });
});
