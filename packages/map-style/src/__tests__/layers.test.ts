import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { describe, expect, it } from "vitest";

import {
  addLayer,
  classicFolders,
  duplicateLayer,
  isLayerVisible,
  moveLayer,
  removeLayer,
  setLayerVisible,
  slotGroups,
  styleLayersTopFirst,
  uniqueLayerId,
} from "../layers";
import { componentKeys, STANDARD_COMPONENTS } from "../standard-groups";

const style = (ids: (string | [string, string])[]): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: ids.map((i) =>
    Array.isArray(i)
      ? ({ id: i[0], type: "fill", source: "s", slot: i[1] } as never)
      : ({ id: i, type: "line", source: "s" } as never),
  ),
});
const ids = (s: StyleSpecification) => s.layers.map((l) => l.id);

describe("layer list", () => {
  it("lists top first and leaves drawn content out", () => {
    const s = style(["land", "water", "wz-draw-a-fill", "roads"]);
    expect(styleLayersTopFirst(s).map((l) => l.id)).toEqual(["roads", "water", "land"]);
  });

  it("makes ids unique across light and dark, and never reserved", () => {
    const a = style(["roads", "roads-2"]);
    const b = style(["roads-3"]);
    expect(uniqueLayerId([a, b], "roads")).toBe("roads-4");
    expect(uniqueLayerId([a], "My layer!")).toBe("My-layer");
    expect(uniqueLayerId([a], "wz-draw-x")).toBe("x");
    expect(uniqueLayerId([a], "  ")).toBe("layer");
  });

  it("adds above a layer or on top, duplicates next to it, removes", () => {
    const s = style(["a", "b"]);
    addLayer(s, { id: "n", type: "line", source: "s" }, "a");
    expect(ids(s)).toEqual(["a", "n", "b"]);
    addLayer(s, { id: "t", type: "line", source: "s" });
    expect(ids(s)).toEqual(["a", "n", "b", "t"]);
    expect(duplicateLayer(s, "a", "a-2")).toBe(true);
    expect(ids(s)).toEqual(["a", "a-2", "n", "b", "t"]);
    expect(duplicateLayer(s, "nope", "x")).toBe(false);
    removeLayer(s, "n");
    expect(ids(s)).toEqual(["a", "a-2", "b", "t"]);
  });

  it("duplicates proxied layers (the editor's immer drafts), which structuredClone can't", () => {
    const s = style(["a"]);
    s.layers[0] = new Proxy(s.layers[0]!, {});
    expect(duplicateLayer(s, "a", "a-2")).toBe(true);
    expect(ids(s)).toEqual(["a", "a-2"]);
  });

  it("hides and shows without leaving an empty layout behind", () => {
    const s = style(["a"]);
    setLayerVisible(s, "a", false);
    expect(isLayerVisible(s.layers[0]!)).toBe(false);
    setLayerVisible(s, "a", true);
    expect(s.layers[0]).not.toHaveProperty("layout");
  });

  it("moves above a layer, to a slot's bottom, and between slots", () => {
    const s = style([
      ["b1", "bottom"],
      ["m1", "middle"],
      ["m2", "middle"],
      ["t1", "top"],
    ]);
    moveLayer(s, "b1", { aboveId: "m2", slot: "middle" });
    expect(ids(s)).toEqual(["m1", "m2", "b1", "t1"]);
    expect(s.layers[2]).toMatchObject({ slot: "middle" });

    moveLayer(s, "t1", { aboveId: null, slot: "middle" });
    expect(ids(s)).toEqual(["t1", "m1", "m2", "b1"]);
    moveLayer(s, "m1", { aboveId: "m1" });
    expect(ids(s)).toEqual(["t1", "m1", "m2", "b1"]);
  });
});

describe("grouping", () => {
  it("puts a classic style's neighbouring layers of a group in one folder, top first", () => {
    const s = style(["land", "water", "waterway", "road-primary", "poi-label", "custom"]);
    expect(classicFolders(s).map((f) => [f.title, f.ids])).toEqual([
      ["Other layers", ["custom"]],
      ["Points of interest", ["poi-label"]],
      ["Major roads", ["road-primary"]],
      ["Water", ["waterway", "water"]],
      ["Land", ["land"]],
    ]);
  });

  it("uses Mapbox's own component labels when the style has them", () => {
    const s = style(["water", "waterway", "road-simple"]);
    (s.layers[0] as { metadata?: object }).metadata = { "mapbox:group": "Land & water, water" };
    (s.layers[1] as { metadata?: object }).metadata = { "mapbox:group": "Land & water, water" };
    (s.layers[2] as { metadata?: object }).metadata = { "mapbox:group": "Road network, surface" };
    expect(classicFolders(s).map((f) => [f.title, f.detail, f.ids])).toEqual([
      ["Road network", "surface", ["road-simple"]],
      ["Land & water", "water", ["waterway", "water"]],
    ]);
  });

  it("sorts a Standard style's own layers by slot", () => {
    const s = style([["walls", "middle"], ["roofs", "middle"], "free", ["pins", "top"]]);
    expect(slotGroups(s)).toEqual({
      none: ["free"],
      top: ["pins"],
      middle: ["roofs", "walls"],
      bottom: [],
    });
  });

  it("lists the basemap parts with only the options this basemap has", () => {
    const land = STANDARD_COMPONENTS.find((c) => c.id === "land-water")!;
    expect(componentKeys(land, { colorLand: {}, colorWater: {}, "theme-data": {} })).toEqual([
      "colorLand",
      "colorWater",
    ]);
  });
});
