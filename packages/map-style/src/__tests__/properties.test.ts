import { describe, expect, it } from "vitest";

import type { StyleSpecification } from "../doc";
import {
  layerPropertySpecs,
  parsePropValue,
  propertyLabel,
  propertySpec,
  renameLayer,
  setLayerProperty,
  writePropValue,
  type PropValue,
} from "../properties";

const roundTrip = (v: unknown) => writePropValue(parsePropValue(v));

describe("layer property specs", () => {
  it("lists paint and layout for a type, without visibility or private ones", () => {
    const names = layerPropertySpecs("line").map((p) => p.name);
    expect(names).toContain("line-color");
    expect(names).toContain("line-cap");
    expect(names).not.toContain("visibility");
  });

  it("knows what each property accepts", () => {
    const width = propertySpec("line", "line-width")!;
    expect(width).toMatchObject({ type: "number", kind: "paint", zoom: true, data: true, min: 0 });
    expect(propertySpec("line", "line-cap")!.values).toEqual(["butt", "round", "square"]);
    expect(propertySpec("fill", "fill-translate")).toMatchObject({
      type: "array",
      item: "number",
      length: 2,
    });
  });

  it("names properties like Studio", () => {
    expect(propertyLabel("line-gap-width")).toBe("Gap width");
    expect(propertyLabel("fill-extrusion-height")).toBe("Height");
    expect(propertyLabel("text-size")).toBe("Text size");
    expect(propertyLabel("icon-image")).toBe("Icon image");
  });
});

describe("property values", () => {
  it("reads unset, single and literal array values", () => {
    expect(parsePropValue(undefined)).toEqual({ mode: "default" });
    expect(parsePropValue("#fff")).toEqual({ mode: "value", value: "#fff" });
    expect(parsePropValue(["literal", [1, 2]])).toEqual({ mode: "value", value: [1, 2] });
    expect(parsePropValue([2, 4], propertySpec("line", "line-dasharray"))).toEqual({
      mode: "value",
      value: [2, 4],
    });
  });

  it("reads and writes zoom stops (linear, exponential, step)", () => {
    const lin = ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 4];
    expect(parsePropValue(lin)).toEqual({
      mode: "zoom",
      rate: { kind: "linear" },
      stops: [
        [10, 1],
        [16, 4],
      ],
    });
    expect(roundTrip(lin)).toEqual(lin);
    const exp = ["interpolate", ["exponential", 1.5], ["zoom"], 5, 0.5, 18, 20];
    expect(roundTrip(exp)).toEqual(exp);
    const step = ["step", ["zoom"], "a", 12, "b"];
    expect(parsePropValue(step)).toMatchObject({ mode: "zoom", rate: { kind: "step" } });
    expect(roundTrip(step)).toEqual(step);
  });

  it("turns legacy zoom functions into expressions", () => {
    expect(
      roundTrip({
        base: 1.4,
        stops: [
          [10, 1],
          [18, 6],
        ],
      }),
    ).toEqual(["interpolate", ["exponential", 1.4], ["zoom"], 10, 1, 18, 6]);
  });

  it("sorts stops and wraps array values in literal", () => {
    const pv: PropValue = {
      mode: "zoom",
      rate: { kind: "linear" },
      stops: [
        [16, [0, 2]],
        [10, [0, 1]],
      ],
    };
    expect(writePropValue(pv)).toEqual([
      "interpolate",
      ["linear"],
      ["zoom"],
      10,
      ["literal", [0, 1]],
      16,
      ["literal", [0, 2]],
    ]);
  });

  it("reads and writes data categories and data ranges", () => {
    const match = ["match", ["get", "class"], "park", "#0f0", "water", "#00f", "#ccc"];
    expect(parsePropValue(match)).toEqual({
      mode: "match",
      field: "class",
      cases: [
        ["park", "#0f0"],
        ["water", "#00f"],
      ],
      fallback: "#ccc",
    });
    expect(roundTrip(match)).toEqual(match);
    const range = ["interpolate", ["linear"], ["get", "height"], 0, 1, 100, 50];
    expect(parsePropValue(range)).toMatchObject({ mode: "range", field: "height" });
    expect(roundTrip(range)).toEqual(range);
  });

  it("keeps anything else as an expression, untouched", () => {
    const expr = ["coalesce", ["get", "name_en"], ["get", "name"]];
    expect(parsePropValue(expr)).toEqual({ mode: "expression", value: expr });
    expect(roundTrip(expr)).toEqual(expr);
    // Stops whose values are themselves expressions (Mapbox's landuse opacity).
    const nested = [
      "interpolate",
      ["linear"],
      ["zoom"],
      8,
      ["match", ["get", "class"], "residential", 0.8, 0.2],
      12,
      0,
    ];
    expect(parsePropValue(nested).mode).toBe("expression");
    expect(parsePropValue(["step", ["zoom"], ["get", "x"], 5, 1]).mode).toBe("expression");
    const grouped = ["match", ["get", "class"], ["a", "b"], 1, 0];
    expect(parsePropValue(grouped).mode).toBe("expression");
  });

  it("drops duplicate categories (match needs unique labels)", () => {
    expect(
      writePropValue({
        mode: "match",
        field: "k",
        cases: [
          ["a", 1],
          ["a", 2],
        ],
        fallback: 0,
      }),
    ).toEqual(["match", ["get", "k"], "a", 1, 0]);
  });
});

describe("editing layers", () => {
  const style = (): StyleSpecification => ({
    version: 8,
    sources: {},
    layers: [
      { id: "a", type: "line", source: "s", paint: { "line-color": "#000" } },
      { id: "b", type: "background" },
    ],
  });

  it("sets and clears a property, dropping an empty group", () => {
    const s = style();
    expect(setLayerProperty(s, "a", "layout", "line-cap", "round")).toBe(true);
    expect(s.layers[0]).toMatchObject({ layout: { "line-cap": "round" } });
    setLayerProperty(s, "a", "layout", "line-cap", undefined);
    expect("layout" in s.layers[0]!).toBe(false);
    expect(setLayerProperty(s, "missing", "paint", "x", 1)).toBe(false);
  });

  it("renames unless the id is taken", () => {
    const s = style();
    expect(renameLayer(s, "a", "b")).toBe(false);
    expect(renameLayer(s, "a", "roads")).toBe(true);
    expect(s.layers.map((l) => l.id)).toEqual(["roads", "b"]);
  });
});
