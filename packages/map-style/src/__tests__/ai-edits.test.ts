import { describe, expect, it } from "vitest";

import {
  applyStyleEdit,
  checkStyleEdits,
  editLabel,
  styleContextForAi,
  type StyleEdit,
} from "../ai-edits";
import type { StyleSpecification } from "../doc";

const classic = (): StyleSpecification =>
  ({
    version: 8,
    sources: { composite: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" } },
    layers: [
      { id: "land", type: "background", paint: { "background-color": "#eee" } },
      {
        id: "water",
        type: "fill",
        source: "composite",
        "source-layer": "water",
        metadata: { "mapbox:group": "Land & water, water" },
        paint: { "fill-color": "#9cf" },
      },
      {
        id: "poi-label",
        type: "symbol",
        source: "composite",
        "source-layer": "poi_label",
        layout: { "text-field": ["get", "name"], "text-font": ["DIN Pro Medium"] },
      },
      { id: "wz-draw-1-fill", type: "fill", source: "wz-draw-1" },
    ],
  }) as unknown as StyleSpecification;

const standard = (): StyleSpecification =>
  ({
    version: 8,
    imports: [
      { id: "basemap", url: "mapbox://styles/mapbox/standard", config: { lightPreset: "day" } },
    ],
    sources: {},
    layers: [],
  }) as unknown as StyleSpecification;

describe("what the model sees", () => {
  it("describes layers with group, data and set properties, not drawings", () => {
    const ctx = styleContextForAi(classic());
    expect(ctx.kind).toBe("classic");
    expect(ctx.layers.map((l) => l.id)).toEqual(["land", "water", "poi-label"]);
    expect(ctx.layers[1]).toMatchObject({
      group: "Land & water / water",
      sourceLayer: "water",
      paint: { "fill-color": "#9cf" },
    });
    expect(ctx.fonts).toEqual([["DIN Pro Medium"]]);
  });

  it("describes long expressions instead of sending a cut-off copy", () => {
    const s = classic();
    const stops = Array.from({ length: 80 }, (_, i) => [i / 4, i]).flat();
    (s.layers[1] as { paint: Record<string, unknown> }).paint["fill-opacity"] = [
      "interpolate",
      ["linear"],
      ["zoom"],
      ...stops,
    ];
    const water = styleContextForAi(s).layers[1] as { paint: Record<string, unknown> };
    expect(water.paint["fill-opacity"]).toBe(
      "(long interpolate expression by zoom, not shown: write a complete new value to change it)",
    );
    expect(water.paint["fill-color"]).toBe("#9cf");
  });

  it("lists a Standard basemap's options", () => {
    const ctx = styleContextForAi(standard());
    expect(ctx.kind).toBe("standard");
    expect(ctx.imports[0]!.config).toEqual({ lightPreset: "day" });
    expect(ctx.configOptions).toHaveProperty("colorWater");
  });
});

describe("checking edits", () => {
  it("keeps valid edits and skips unknown layers, properties and bad values", () => {
    const edits: StyleEdit[] = [
      { op: "setProperty", layer: "water", kind: "paint", name: "fill-color", value: "#1e3a8a" },
      { op: "setProperty", layer: "nope", kind: "paint", name: "fill-color", value: "#000" },
      { op: "setProperty", layer: "water", kind: "paint", name: "line-width", value: 2 },
      { op: "setProperty", layer: "water", kind: "paint", name: "fill-opacity", value: "very" },
      { op: "setVisibility", layer: "poi-label", visible: false },
    ];
    const { ok, skipped, style } = checkStyleEdits(classic(), edits);
    expect(ok.map((e) => e.op)).toEqual(["setProperty", "setVisibility"]);
    expect(skipped.map((s) => s.reason)).toEqual([
      "There's no layer called nope",
      "fill layers don't have line-width",
      expect.stringMatching(/number expected/),
    ]);
    expect(style.layers[1]).toMatchObject({ paint: { "fill-color": "#1e3a8a" } });
  });

  it("sets basemap options it knows, and not others", () => {
    const s = standard();
    expect(
      applyStyleEdit(s, {
        op: "setConfig",
        importId: "basemap",
        key: "lightPreset",
        value: "night",
      }),
    ).toBeNull();
    expect(s.imports![0]).toMatchObject({ config: { lightPreset: "night" } });
    expect(
      applyStyleEdit(s, { op: "setConfig", importId: "basemap", key: "made-up", value: 1 }),
    ).toMatch(/no option/);
  });

  it("turns terrain on with its elevation source, and other settings off", () => {
    const s = classic();
    applyStyleEdit(s, { op: "setRoot", key: "terrain", value: { exaggeration: 1.5 } });
    expect((s as unknown as { terrain: unknown }).terrain).toEqual({
      source: "mapbox-dem",
      exaggeration: 1.5,
    });
    expect(s.sources["mapbox-dem"]).toBeDefined();
    applyStyleEdit(s, { op: "setRoot", key: "terrain", value: null });
    expect(s.sources["mapbox-dem"]).toBeUndefined();
  });

  it("swaps fonts and labels edits in words", () => {
    const s = classic();
    expect(
      applyStyleEdit(s, { op: "replaceFont", from: ["DIN Pro Medium"], to: ["Roboto Bold"] }),
    ).toBeNull();
    expect(
      editLabel({
        op: "setProperty",
        layer: "water",
        kind: "paint",
        name: "fill-color",
        value: "#123",
      }),
    ).toBe("water · Color → #123");
    expect(editLabel({ op: "setVisibility", layer: "poi-label", visible: false })).toBe(
      "Hide poi-label",
    );
    expect(editLabel({ op: "setRoot", key: "fog", value: { color: "#223", range: [1, 8] } })).toBe(
      "Set atmosphere (fog)",
    );
    expect(editLabel({ op: "setRoot", key: "projection", value: { name: "globe" } })).toBe(
      "Projection → globe",
    );
    expect(editLabel({ op: "setRoot", key: "snow", value: null })).toBe("Turn off Snow");
  });
});
