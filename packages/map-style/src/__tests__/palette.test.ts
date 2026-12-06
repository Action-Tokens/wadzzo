import { describe, expect, it } from "vitest";

import { paletteFromPixels } from "../color";

/** RGBA pixels: [r, g, b, a] repeated n times each. */
const pixels = (...runs: [number[], number][]) =>
  Uint8ClampedArray.from(runs.flatMap(([c, n]) => Array.from({ length: n }, () => c).flat()));

describe("paletteFromPixels", () => {
  it("lists the main colours, most common first", () => {
    const p = pixels([[10, 30, 80, 255], 50], [[240, 200, 120, 255], 30], [[30, 140, 60, 255], 10]);
    expect(paletteFromPixels(p)).toEqual(["#0a1e50", "#f0c878", "#1e8c3c"]);
  });

  it("skips colours close to one already picked", () => {
    const p = pixels(
      [[100, 150, 200, 255], 40],
      [[110, 155, 210, 255], 30],
      [[200, 50, 50, 255], 5],
    );
    expect(paletteFromPixels(p)).toEqual(["#6496c8", "#c83232"]);
  });

  it("ignores transparent pixels and stops at the count", () => {
    const p = pixels(
      [[0, 0, 0, 0], 100],
      [[255, 0, 0, 255], 5],
      [[0, 255, 0, 255], 4],
      [[0, 0, 255, 255], 3],
    );
    expect(paletteFromPixels(p, 2)).toEqual(["#ff0000", "#00ff00"]);
  });

  it("gives nothing for an empty or see-through image", () => {
    expect(paletteFromPixels([])).toEqual([]);
    expect(paletteFromPixels(pixels([[9, 9, 9, 10], 20]))).toEqual([]);
  });
});
