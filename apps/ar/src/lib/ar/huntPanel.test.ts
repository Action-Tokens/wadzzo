import { describe, expect, it } from "vitest";

import { panelHeights, restingSize, sizeFor } from "./huntPanel";

const heights = panelHeights(800, 100);

describe("the treasure map under the camera", () => {
  it("is large while the spot is far and gives way to the camera near it", () => {
    expect(sizeFor(400, "half")).toBe("full");
    expect(sizeFor(60, "full")).toBe("half");
  });

  it("does not flip back and forth around the edge", () => {
    expect(sizeFor(115, "full")).toBe("full");
    expect(sizeFor(115, "half")).toBe("half");
  });

  it("stays as it was without a location", () => {
    expect(sizeFor(null, "full")).toBe("full");
  });

  it("rests at the nearest size, or where a flick was going", () => {
    expect(restingSize(heights, 330, 0)).toBe("half");
    expect(restingSize(heights, 330, -1500)).toBe("closed");
    expect(restingSize(heights, 120, 0)).toBe("closed");
    expect(restingSize(heights, 380, 1200)).toBe("full");
  });

  it("is never shorter than its clue, on a very short screen too", () => {
    const short = panelHeights(200, 120);
    expect(short.half).toBeGreaterThanOrEqual(120);
    expect(short.half).toBeLessThanOrEqual(short.full);
  });

  it("is as tall as its clue in a hunt without a map", () => {
    expect(panelHeights(800, 100, false)).toEqual({ closed: 0, half: 100, full: 100 });
  });
});
