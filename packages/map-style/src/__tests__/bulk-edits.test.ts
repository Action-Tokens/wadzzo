import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { describe, expect, it } from "vitest";

import type { StyleEdit } from "@wadzzo/agent-contract";

import { applyStyleEdit, checkStyleEdits, editLabel } from "../ai-edits";
import { bulkLayerCount } from "../bulk-edits";
import { adjustColor, colorHsl, mapColors, recolorColor } from "../color";

const make = () =>
  ({
    version: 8,
    sources: { x: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" } },
    glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
    layers: [
      { id: "land", type: "background", paint: { "background-color": "#f2efe9" } },
      {
        id: "water",
        type: "fill",
        source: "x",
        "source-layer": "water",
        paint: { "fill-color": "#3366cc", "fill-opacity": 0.8 },
      },
      {
        id: "road-primary",
        type: "line",
        source: "x",
        "source-layer": "road",
        paint: {
          "line-color": ["interpolate", ["linear"], ["zoom"], 8, "#ffcc00", 16, "#cc9900"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 16, 6],
        },
      },
      {
        id: "road-street",
        type: "line",
        source: "x",
        "source-layer": "road",
        paint: { "line-color": "#999999", "line-width": 2 },
      },
      {
        id: "poi-label",
        type: "symbol",
        source: "x",
        "source-layer": "poi_label",
        layout: {
          "text-field": ["get", "name"],
          "text-size": 12,
          "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
        },
        paint: { "text-color": "#333333", "text-halo-color": "#ffffff", "text-halo-width": 1 },
      },
      {
        id: "place-label",
        type: "symbol",
        source: "x",
        "source-layer": "place_label",
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["DIN Pro Regular", "Arial Unicode MS Regular"],
        },
        paint: { "text-color": "#000000" },
      },
    ],
  }) as unknown as StyleSpecification;

const paint = (s: StyleSpecification, id: string, name: string) =>
  (s.layers.find((l) => l.id === id) as { paint?: Record<string, unknown> }).paint?.[name];
const layout = (s: StyleSpecification, id: string, name: string) =>
  (s.layers.find((l) => l.id === id) as { layout?: Record<string, unknown> }).layout?.[name];

describe("colour maths", () => {
  it("turns hue, scales saturation and lightness, tints", () => {
    expect(adjustColor("#ff0000", { hue: 120 })).toBe("#00ff00");
    expect(adjustColor("#ff0000", { saturation: 0 })).toBe("#808080");
    expect(adjustColor("#808080", { lightness: 0.5 })).toBe("#404040");
    expect(adjustColor("#000000", { tint: { color: "#ffffff", amount: 0.5 } })).toBe("#808080");
    expect(adjustColor("not a colour", { hue: 10 })).toBeNull();
  });

  it("keeps a colour's alpha", () => {
    expect(adjustColor("rgba(255, 0, 0, 0.5)", { hue: 120 })).toBe("rgba(0, 255, 0, 0.5)");
  });

  it("recolours the family near `from`, leaving other colours and greys", () => {
    const toTeal = (c: string) => recolorColor(c, "#0000ff", "#008080");
    expect(colorHsl(toTeal("#3366cc")!)!.h).toBeGreaterThan(160);
    expect(colorHsl(toTeal("#3366cc")!)!.h).toBeLessThan(200);
    expect(toTeal("#ff0000")).toBe("#ff0000");
    expect(toTeal("#999999")).toBe("#999999");
  });

  it("maps only the colours an expression can output", () => {
    const seen: string[] = [];
    const up = (c: string) => (seen.push(c), "#000000");
    expect(
      mapColors(["match", ["get", "class"], "red", "#111111", "park", "#222222", "#333333"], up),
    ).toEqual(["match", ["get", "class"], "red", "#000000", "park", "#000000", "#000000"]);
    expect(mapColors(["step", ["zoom"], "#111111", 8, "#222222"], up)).toEqual([
      "step",
      ["zoom"],
      "#000000",
      8,
      "#000000",
    ]);
    expect(
      mapColors(["interpolate", ["linear"], ["zoom"], 8, "#111111", 16, "#222222"], up),
    ).toEqual(["interpolate", ["linear"], ["zoom"], 8, "#000000", 16, "#000000"]);
    expect(mapColors({ stops: [[8, "#111111"]] }, up)).toEqual({ stops: [[8, "#000000"]] });
  });
});

describe("whole-map edits", () => {
  it("adjustColors changes every colour in scope, incl. those inside expressions", () => {
    const s = make();
    expect(
      applyStyleEdit(s, { op: "adjustColors", scope: { groups: ["Water"] }, lightness: 0.5 }),
    ).toBeNull();
    expect(paint(s, "water", "fill-color")).not.toBe("#3366cc");
    // Other layers untouched.
    expect(paint(s, "land", "background-color")).toBe("#f2efe9");

    const all = make();
    applyStyleEdit(all, { op: "adjustColors", saturation: 0 });
    expect(paint(all, "road-street", "line-color")).toBe("#999999");
    expect(JSON.stringify(paint(all, "road-primary", "line-color"))).not.toContain("#ffcc00");
    // Only colour properties: opacity and widths stay.
    expect(paint(all, "water", "fill-opacity")).toBe(0.8);
    expect(paint(all, "road-street", "line-width")).toBe(2);
  });

  it("adjustColors reaches the basemap's colour options when the scope allows", () => {
    const s = {
      ...make(),
      imports: [
        {
          id: "basemap",
          url: "mapbox://styles/mapbox/standard",
          config: { colorWater: "#ff0000", lightPreset: "day" },
        },
      ],
    } as unknown as StyleSpecification;
    applyStyleEdit(s, { op: "adjustColors", hue: 120 });
    expect((s.imports![0] as { config: Record<string, unknown> }).config).toEqual({
      colorWater: "#00ff00",
      lightPreset: "day",
    });
    const only = structuredClone(s);
    (only.imports![0] as { config: Record<string, unknown> }).config.colorWater = "#ff0000";
    applyStyleEdit(only, { op: "adjustColors", scope: { groups: ["Water"] }, hue: 120 });
    expect((only.imports![0] as { config: Record<string, unknown> }).config.colorWater).toBe(
      "#ff0000",
    );
  });

  it("recolor moves one colour family", () => {
    const s = make();
    applyStyleEdit(s, { op: "recolor", from: "#0000ff", to: "#008080" });
    expect(paint(s, "water", "fill-color")).not.toBe("#3366cc");
    expect(paint(s, "road-street", "line-color")).toBe("#999999");
  });

  it("scaleSizes multiplies widths (also inside zoom expressions) and sizes", () => {
    const s = make();
    expect(
      applyStyleEdit(s, {
        op: "scaleSizes",
        property: "line-width",
        factor: 2,
        scope: { groups: ["Major roads"] },
      }),
    ).toBeNull();
    expect(paint(s, "road-street", "line-width")).toBe(2);
    expect(paint(s, "road-primary", "line-width")).toEqual([
      "interpolate",
      ["linear"],
      ["zoom"],
      8,
      2,
      16,
      12,
    ]);
    applyStyleEdit(s, { op: "scaleSizes", property: "text-size", factor: 1.5 });
    expect(layout(s, "poi-label", "text-size")).toBe(18);
    // A label that sets no size scales the default (16).
    expect(layout(s, "place-label", "text-size")).toBe(24);
    expect(applyStyleEdit(s, { op: "scaleSizes", property: "line-width", factor: 20 })).toMatch(
      /between 0.1 and 10/,
    );
  });

  it("setFontFamily switches every label's family and keeps its weight", () => {
    const s = make();
    expect(applyStyleEdit(s, { op: "setFontFamily", family: "Roboto" })).toBeNull();
    expect(layout(s, "poi-label", "text-font")).toEqual(["Roboto Bold", "Arial Unicode MS Bold"]);
    expect(layout(s, "place-label", "text-font")).toEqual([
      "Roboto Regular",
      "Arial Unicode MS Regular",
    ]);
    expect(applyStyleEdit(s, { op: "setFontFamily", family: "Comic Sans" })).toMatch(
      /isn't a font we host/,
    );
  });

  it("says why when the scope matches nothing", () => {
    const s = make();
    expect(
      applyStyleEdit(s, { op: "adjustColors", scope: { groups: ["Dragons"] }, hue: 10 }),
    ).toMatch(/No layer matches Dragons/);
    expect(applyStyleEdit(s, { op: "adjustColors" })).toMatch(/needs a hue/);
    expect(
      applyStyleEdit(s, { op: "adjustColors", hue: 10, tint: { color: "nope", amount: 1 } }),
    ).toMatch(/isn't a colour/);
  });

  it("is checked and labelled like any other edit", () => {
    const edit: StyleEdit = {
      op: "adjustColors",
      scope: { groups: ["Water", "Land"] },
      hue: 20,
      saturation: 0.8,
    };
    expect(editLabel(edit)).toBe("Colours · Water, Land → hue +20°, saturation ×0.8");
    const out = checkStyleEdits(make(), [
      edit,
      { op: "scaleSizes", property: "line-width", factor: 1.2 },
    ]);
    expect(out.ok).toHaveLength(2);
    expect(bulkLayerCount(make(), edit)).toBe(2);
    expect(bulkLayerCount(make(), { op: "setVisibility", layer: "water", visible: false })).toBe(0);
  });
});
