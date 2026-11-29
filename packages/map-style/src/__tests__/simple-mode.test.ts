import { describe, expect, it } from "vitest";

import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import {
  CLASSIC_GROUPS,
  classicGroupsFor,
  formatColor,
  groupStandardSchema,
  parseColor,
  readBuildings,
  readGroup,
  scaleValue,
  setBuildingsHeight,
  setGroupColor,
  setGroupScale,
  setGroupVisible,
  setWallColor,
  setWallTexture,
  standardControl,
  standardLabel,
  validateStyle,
} from "..";

const group = (id: string) => CLASSIC_GROUPS.find((g) => g.id === id)!;

const classic = (): StyleSpecification => ({
  version: 8,
  glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
  sources: { composite: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" } },
  layers: [
    { id: "land", type: "background", paint: { "background-color": "#eeeeee" } },
    {
      id: "water",
      type: "fill",
      source: "composite",
      "source-layer": "water",
      paint: { "fill-color": "#99ccff" },
    },
    {
      id: "road-primary",
      type: "line",
      source: "composite",
      "source-layer": "road",
      paint: {
        "line-color": "#ffffff",
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 12, 0.5, 18, 20],
      },
    },
    {
      id: "road-street",
      type: "line",
      source: "composite",
      "source-layer": "road",
      paint: { "line-color": "#fafafa" },
    },
    {
      id: "settlement-major-label",
      type: "symbol",
      source: "composite",
      "source-layer": "place_label",
      layout: { "text-field": ["get", "name"], "text-size": ["step", ["zoom"], 12, 10, 16] },
    },
  ],
});

describe("colours", () => {
  it("parses CSS colours to hex + alpha and formats back", () => {
    expect(parseColor("hsl(200, 100%, 80%)")).toEqual({ hex: "#99ddff", alpha: 1 });
    expect(parseColor("rgba(0,0,0,0.5)")).toEqual({ hex: "#000000", alpha: 0.5 });
    expect(parseColor(["get", "c"])).toBeNull();
    expect(formatColor("#ABCDEF")).toBe("#abcdef");
    expect(formatColor("#000000", 0.5)).toBe("rgba(0, 0, 0, 0.5)");
  });
});

describe("Standard groups", () => {
  const schema = {
    lightPreset: { type: "string", default: "day", values: ["dawn", "day", "dusk", "night"] },
    colorWater: { type: "color", default: "hsl(200, 100%, 80%)" },
    show3dTrees: { type: "boolean", default: true },
    densityPointOfInterestLabels: {
      type: "number",
      default: 3,
      minValue: 1,
      maxValue: 5,
      stepValue: 1,
    },
    "theme-data": { type: "string", default: "" },
    somethingNew: { type: "boolean", default: false },
  };
  it("sorts options into sections, hides data blobs and puts unknowns in More", () => {
    const groups = groupStandardSchema(schema);
    expect(groups.map((g) => g.id)).toEqual(["light", "colours", "labels", "3d", "more"]);
    expect(groups.flatMap((g) => g.keys)).not.toContain("theme-data");
    expect(groups.at(-1)?.keys).toEqual(["somethingNew"]);
  });
  it("picks a control per option", () => {
    expect(standardControl("lightPreset", schema.lightPreset)).toMatchObject({ kind: "enum" });
    expect(standardControl("colorWater", schema.colorWater)).toEqual({ kind: "color" });
    expect(standardControl("show3dTrees", schema.show3dTrees)).toEqual({ kind: "boolean" });
    expect(standardControl("density", schema.densityPointOfInterestLabels)).toEqual({
      kind: "number",
      min: 1,
      max: 5,
      step: 1,
    });
    expect(standardLabel("somethingNew")).toBe("Something new");
  });
});

describe("scaleValue", () => {
  it("scales numbers and the outputs of zoom expressions only", () => {
    expect(scaleValue(2, 1.5)).toBe(3);
    expect(scaleValue(["interpolate", ["linear"], ["zoom"], 10, 1, 16, 4], 2)).toEqual([
      "interpolate",
      ["linear"],
      ["zoom"],
      10,
      2,
      16,
      8,
    ]);
    expect(scaleValue(["step", ["zoom"], 12, 10, 16], 0.5)).toEqual(["step", ["zoom"], 6, 10, 8]);
    expect(scaleValue(["get", "w"], 2)).toEqual(["*", 2, ["get", "w"]]);
    expect(
      scaleValue(
        {
          stops: [
            [10, 1],
            [16, 4],
          ],
        },
        2,
      ),
    ).toEqual({
      stops: [
        [10, 2],
        [16, 8],
      ],
    });
  });
});

describe("classic groups", () => {
  it("finds the groups a style has", () => {
    expect(classicGroupsFor(classic()).map((g) => g.id)).toEqual([
      "land",
      "water",
      "roads-major",
      "roads-minor",
      "labels-place",
    ]);
  });
  it("hides, recolours and reads back", () => {
    const s = classic();
    setGroupVisible(s, group("water"), false);
    setGroupColor(s, group("land"), "#123456");
    expect(readGroup(s, group("water")).visible).toBe(false);
    expect(readGroup(s, group("land")).color).toBe("#123456");
    setGroupVisible(s, group("water"), true);
    expect(readGroup(s, group("water")).visible).toBe(true);
    expect(validateStyle(s)).toEqual([]);
  });
  it("scales road width from the template's value and undoes at 1×", () => {
    const s = classic();
    const original = structuredClone(
      (s.layers[2] as { paint: Record<string, unknown> }).paint["line-width"],
    );
    setGroupScale(s, group("roads-major"), 2);
    setGroupScale(s, group("roads-major"), 3); // from the original, not compounded
    const road = s.layers[2] as {
      paint: Record<string, unknown>;
      metadata?: Record<string, unknown>;
    };
    expect(road.paint["line-width"]).toEqual([
      "interpolate",
      ["exponential", 1.5],
      ["zoom"],
      12,
      1.5,
      18,
      60,
    ]);
    expect(readGroup(s, group("roads-major")).scale).toBe(3);
    expect(validateStyle(s)).toEqual([]);
    setGroupScale(s, group("roads-major"), 1);
    expect(road.paint["line-width"]).toEqual(original);
    expect(road.metadata).toEqual({});
  });
  it("scales label size (layout)", () => {
    const s = classic();
    setGroupScale(s, group("labels-place"), 1.5);
    expect((s.layers[4] as { layout: Record<string, unknown> }).layout["text-size"]).toEqual([
      "step",
      ["zoom"],
      18,
      10,
      24,
    ]);
    expect(validateStyle(s)).toEqual([]);
  });
});

describe("Wadzzo buildings", () => {
  const style = (): StyleSpecification => ({
    version: 8,
    imports: [{ id: "basemap", url: "mapbox://styles/mapbox/standard" }],
    sources: { s: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" } },
    layers: [
      {
        id: "wadzzo-walls",
        type: "fill-extrusion",
        source: "s",
        "source-layer": "building",
        paint: {
          "fill-extrusion-pattern": "wz-m0",
          "fill-extrusion-height": [
            "interpolate",
            ["linear"],
            ["zoom"],
            14,
            0,
            15,
            ["get", "height"],
          ],
        },
      },
      {
        id: "wadzzo-roofs",
        type: "fill-extrusion",
        source: "s",
        "source-layer": "building",
        paint: { "fill-extrusion-color": "#d5e0d8" },
      },
    ],
  });
  it("turns the texture off for a wall colour and back on", () => {
    const s = style();
    setWallColor(s, "#ff0000");
    expect(readBuildings(s)).toMatchObject({
      textured: false,
      wallColor: "#ff0000",
      roofColor: "#d5e0d8",
    });
    setWallTexture(s, true);
    expect(readBuildings(s).textured).toBe(true);
  });
  it("scales heights from the template's values", () => {
    const s = style();
    setBuildingsHeight(s, 2);
    expect(
      (s.layers[0] as { paint: Record<string, unknown> }).paint["fill-extrusion-height"],
    ).toEqual(["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["*", 2, ["get", "height"]]]);
    expect(readBuildings(s).height).toBe(2);
    setBuildingsHeight(s, 1);
    expect(readBuildings(s).height).toBe(1);
    expect(
      (s.layers[0] as { paint: Record<string, unknown> }).paint["fill-extrusion-height"],
    ).toEqual(["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["get", "height"]]);
  });
});

describe("related layers", () => {
  it("hide with their group but keep their colour", () => {
    const s = classic();
    s.layers.push({
      id: "road-primary-case",
      type: "line",
      source: "composite",
      "source-layer": "road",
      paint: { "line-color": "#999999" },
    });
    setGroupVisible(s, group("roads-major"), false);
    setGroupColor(s, group("roads-major"), "#ff0000");
    const casing = s.layers.at(-1) as {
      layout?: Record<string, unknown>;
      paint: Record<string, unknown>;
    };
    expect(casing.layout?.visibility).toBe("none");
    expect(casing.paint["line-color"]).toBe("#999999");
  });
});
