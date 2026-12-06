import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { describe, expect, it } from "vitest";

import { groupEditsForReview, reviewValue } from "../ai-review";

const style = {
  version: 8,
  sources: {},
  imports: [
    { id: "basemap", url: "mapbox://styles/mapbox/standard", config: { colorWater: "#88c" } },
  ],
  layers: [
    { id: "water", type: "fill", source: "x", paint: { "fill-color": "#aad" } },
    { id: "road-primary", type: "line", source: "x", paint: { "line-width": 2 } },
    { id: "poi-label", type: "symbol", source: "x" },
    { id: "my-areas", type: "fill", source: "x" },
  ],
} as unknown as StyleSpecification;

describe("groupEditsForReview", () => {
  const groups = groupEditsForReview(style, [
    {
      id: "a",
      edit: {
        op: "setProperty",
        layer: "water",
        kind: "paint",
        name: "fill-color",
        value: "#0b1f3a",
      },
    },
    {
      id: "b",
      edit: {
        op: "setProperty",
        layer: "road-primary",
        kind: "paint",
        name: "line-width",
        value: ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 4],
      },
    },
    { id: "c", edit: { op: "setVisibility", layer: "poi-label", visible: false } },
    { id: "d", edit: { op: "setConfig", importId: "basemap", key: "colorWater", value: "#123" } },
    { id: "e", edit: { op: "setConfig", importId: "basemap", key: "lightPreset", value: "night" } },
    { id: "f", edit: { op: "setRoot", key: "fog", value: { color: "#fff" } } },
    { id: "g", edit: { op: "replaceFont", from: ["DIN Pro Regular"], to: ["Roboto Regular"] } },
    {
      id: "h",
      edit: { op: "setProperty", layer: "water", kind: "paint", name: "fill-opacity", value: 0.8 },
    },
    {
      id: "i",
      edit: {
        op: "setProperty",
        layer: "my-areas",
        kind: "paint",
        name: "fill-color",
        value: "red",
      },
    },
  ]);
  const byTitle = Object.fromEntries(groups.map((g) => [g.title, g]));

  it("groups by what the edit changes, in first-seen order", () => {
    expect(groups.map((g) => g.title)).toEqual([
      "Water",
      "Major roads",
      "Points of interest",
      "Basemap · Colours",
      "Basemap · Light",
      "Atmosphere & 3D",
      "Fonts",
      "Areas & buildings",
    ]);
    expect(byTitle.Water!.items.map((i) => i.id)).toEqual(["a", "h"]);
  });

  it("shows before and after, with colour swatches", () => {
    const water = byTitle.Water!.items[0]!;
    expect(water).toMatchObject({
      title: "water · Color",
      before: "#aad",
      after: "#0b1f3a",
      colorBefore: "#aad",
      colorAfter: "#0b1f3a",
      layer: "water",
    });
    expect(byTitle["Basemap · Colours"]!.items[0]).toMatchObject({
      before: "#88c",
      after: "#123",
    });
    expect(byTitle["Basemap · Light"]!.items[0]).toMatchObject({
      before: "default",
      after: "night",
    });
    expect(byTitle["Atmosphere & 3D"]!.items[0]).toMatchObject({ before: "off", after: "on" });
    expect(byTitle.Fonts!.items[0]).toMatchObject({
      before: "DIN Pro Regular",
      after: "Roboto Regular",
    });
  });

  it("summarises expressions instead of printing them", () => {
    expect(byTitle["Major roads"]!.items[0]!.after).toBe("changes with zoom");
    expect(reviewValue(["match", ["get", "class"], "a", 1, 2])).toBe("depends on the feature");
  });

  it("puts whole-map edits in one group with how many layers they reach", () => {
    const g = groupEditsForReview(style, [
      { id: "w", edit: { op: "adjustColors", scope: { groups: ["Water"] }, hue: 20 } },
      { id: "r", edit: { op: "recolor", from: "#0000ff", to: "#008080" } },
      { id: "s", edit: { op: "scaleSizes", property: "line-width", factor: 1.4 } },
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]!.title).toBe("Whole-map changes");
    expect(g[0]!.items[0]).toMatchObject({
      title: "Colours · Water",
      after: "hue +20°",
      detail: "1 layer",
    });
    expect(g[0]!.items[1]).toMatchObject({
      after: "#0000ff → #008080",
      colorAfter: "#008080",
      detail: "4 layers",
    });
    expect(g[0]!.items[2]).toMatchObject({ title: "line-width · the whole map", after: "×1.4" });
  });
});
