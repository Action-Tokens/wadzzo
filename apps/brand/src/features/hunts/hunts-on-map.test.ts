import { describe, expect, it } from "vitest";

import { huntsOnMap, piecePicture } from "./hunts-on-map";

const map = (start: { lat: number; lng: number } | null) => ({
  v: 1 as const,
  start,
  bends: [],
  drawings: [],
  pictureOf: null,
});
const hunt = (id: string, more: object = {}) => ({
  id,
  title: `Hunt ${id}`,
  coverImage: "https://bucket/c.jpg",
  map: map({ lat: 0, lng: 0 }),
  spots: [
    { id: `${id}-1`, lat: 1, lng: 1 },
    { id: `${id}-2`, lat: 2, lng: 2 },
  ],
  ...more,
});

describe("every hunt on the brand map", () => {
  it("joins the start and the spots, with each spot a numbered piece and the last the end", () => {
    const shown = huntsOnMap([hunt("a")], null);
    expect(shown.sections).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [1, 1],
        [2, 2],
      ],
    ]);
    expect(shown.starts).toEqual([{ huntId: "a", title: "Hunt a", lat: 0, lng: 0 }]);
    expect(shown.spots.map((s) => [s.huntId, s.index, s.end, s.count, s.cover])).toEqual([
      ["a", 0, false, 2, "https://bucket/c.jpg"],
      ["a", 1, true, 2, "https://bucket/c.jpg"],
    ]);
  });

  it("hides the plain pins under the hunt's spots", () => {
    expect(huntsOnMap([hunt("a")], null).spotPins).toEqual(new Set(["a-1", "a-2"]));
  });

  it("leaves out the hunt open in the hunt maker (it draws that one)", () => {
    const shown = huntsOnMap([hunt("a"), hunt("b")], "a");
    expect(shown.starts.map((s) => s.huntId)).toEqual(["b"]);
    expect([...shown.spotPins]).toEqual(["b-1", "b-2"]);
  });

  it("draws no line for a hunt with no start yet, only its pieces", () => {
    const shown = huntsOnMap([hunt("a", { map: map(null) })], null);
    expect(shown.sections).toEqual([]);
    expect(shown.starts).toEqual([]);
    expect(shown.spots).toHaveLength(2);
  });
});

describe("the picture inside a hunt's puzzle pieces", () => {
  it("is the cover, else the brand's picture, else the platform logo", () => {
    expect(piecePicture("cover.jpg", "brand.jpg", "logo.png")).toBe("cover.jpg");
    expect(piecePicture(null, "brand.jpg", "logo.png")).toBe("brand.jpg");
    expect(piecePicture(null, "", "logo.png")).toBe("logo.png");
    expect(piecePicture(undefined, undefined, "logo.png")).toBe("logo.png");
  });
});
