import { describe, expect, it } from "vitest";

import type { StyleEdit } from "@wadzzo/agent-contract";

import {
  MAX_EDITS,
  mergeParts,
  modelAnswer,
  splitModelEdit,
  targetOf,
  toStyleEdit,
  type ModelEdit,
} from "./convert";

const blank: ModelEdit = {
  op: "setProperty",
  layer: null,
  kind: null,
  name: null,
  valueJson: null,
  visible: null,
  minzoom: null,
  maxzoom: null,
  importId: null,
  key: null,
  fromFont: null,
  toFont: null,
  scopeGroups: null,
  scopeLayers: null,
  hue: null,
  saturation: null,
  lightness: null,
  tintColor: null,
  tintAmount: null,
  fromColor: null,
  toColor: null,
  tolerance: null,
  factor: null,
  family: null,
  sizeProperty: null,
};

describe("model answer → style edits", () => {
  it("parses property values from JSON text, expressions included", () => {
    expect(
      toStyleEdit({
        ...blank,
        layer: "water",
        kind: "paint",
        name: "fill-color",
        valueJson: '"#1e3a8a"',
      }),
    ).toEqual({
      edit: {
        op: "setProperty",
        layer: "water",
        kind: "paint",
        name: "fill-color",
        value: "#1e3a8a",
      },
    });
    const expr = '["interpolate",["linear"],["zoom"],10,1,16,4]';
    expect(
      toStyleEdit({ ...blank, layer: "road", kind: "paint", name: "line-width", valueJson: expr }),
    ).toMatchObject({
      edit: { value: ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 4] },
    });
  });

  it("keeps a complete expression the model followed with a stray bracket", () => {
    const expr =
      '["interpolate",["linear"],["zoom"],5,["match",["get","class"],["a","b"],1,0.5],18,4]';
    expect(
      toStyleEdit({
        ...blank,
        layer: "road",
        kind: "paint",
        name: "line-width",
        valueJson: `${expr}}`,
      }),
    ).toMatchObject({ edit: { value: JSON.parse(expr) as unknown } });
    expect(
      toStyleEdit({
        ...blank,
        layer: "road",
        kind: "paint",
        name: "line-width",
        valueJson: `${expr}]]`,
      }),
    ).toMatchObject({ edit: { value: JSON.parse(expr) as unknown } });
    expect(
      toStyleEdit({
        ...blank,
        layer: "road",
        kind: "paint",
        name: "line-width",
        valueJson: `${expr}},{`,
      }),
    ).toMatchObject({ edit: { value: JSON.parse(expr) as unknown } });
    // A cut-off value is still refused.
    expect(
      toStyleEdit({
        ...blank,
        layer: "road",
        kind: "paint",
        name: "line-width",
        valueJson: '["interpolate",["linear"',
      }),
    ).toHaveProperty("reason");
    // Text after a value isn't guessed at.
    expect(
      toStyleEdit({
        ...blank,
        layer: "road",
        kind: "paint",
        name: "line-width",
        valueJson: "[1,2] and more",
      }),
    ).toHaveProperty("reason");
  });

  it("skips malformed edits with a reason", () => {
    expect(
      toStyleEdit({
        ...blank,
        layer: "water",
        kind: "paint",
        name: "fill-color",
        valueJson: '["get", "colour"',
      }),
    ).toEqual({
      reason: 'The value for fill-color isn\'t valid JSON: ["get", "colour"',
    });
    expect(toStyleEdit({ ...blank, op: "setVisibility", layer: "x" })).toEqual({
      reason: "setVisibility needs visible",
    });
    expect(toStyleEdit({ ...blank, op: "setRoot", key: "sky", valueJson: "{}" })).toEqual({
      reason: "sky isn't a map setting",
    });
  });

  it("takes basemap options as plain text when the model forgets the quotes", () => {
    expect(
      toStyleEdit({
        ...blank,
        op: "setConfig",
        importId: "basemap",
        key: "lightPreset",
        valueJson: "night",
      }),
    ).toEqual({
      edit: { op: "setConfig", importId: "basemap", key: "lightPreset", value: "night" },
    });
    expect(
      toStyleEdit({
        ...blank,
        op: "setConfig",
        importId: "basemap",
        key: "showPlaceLabels",
        valueJson: "false",
      }),
    ).toEqual({
      edit: { op: "setConfig", importId: "basemap", key: "showPlaceLabels", value: false },
    });
  });

  it("reads turning a setting off, fonts and zoom ranges", () => {
    expect(toStyleEdit({ ...blank, op: "setRoot", key: "fog", valueJson: "null" })).toEqual({
      edit: { op: "setRoot", key: "fog", value: null },
    });
    expect(
      toStyleEdit({
        ...blank,
        op: "replaceFont",
        fromFont: ["DIN Pro Medium"],
        toFont: ["Roboto Bold"],
      }),
    ).toEqual({
      edit: { op: "replaceFont", from: ["DIN Pro Medium"], to: ["Roboto Bold"] },
    });
    expect(toStyleEdit({ ...blank, op: "setZoomRange", layer: "poi", minzoom: 14 })).toEqual({
      edit: { op: "setZoomRange", layer: "poi", minzoom: 14 },
    });
  });

  it("splits settings the model packed into one keyless setRoot", () => {
    const packed = {
      ...blank,
      op: "setRoot" as const,
      valueJson: '{"fog":{"range":[0.5,10]},"terrain":{"exaggeration":1.5}}',
    };
    expect(splitModelEdit(packed).map(toStyleEdit)).toEqual([
      { edit: { op: "setRoot", key: "fog", value: { range: [0.5, 10] } } },
      { edit: { op: "setRoot", key: "terrain", value: { exaggeration: 1.5 } } },
    ]);
    expect(
      splitModelEdit({ ...blank, op: "setRoot", name: "snow", valueJson: "null" })[0],
    ).toMatchObject({
      key: "snow",
    });
    // Anything else is left for toStyleEdit to refuse.
    const other = { ...blank, op: "setRoot" as const, valueJson: '{"color":"#fff"}' };
    expect(splitModelEdit(other)).toEqual([other]);
  });

  it("keeps a text value followed by stray brackets", () => {
    const m = { ...blank, layer: "water", kind: "paint" as const, name: "fill-color" };
    expect(toStyleEdit({ ...m, valueJson: '"hsl(0, 0%, 10%)"},{' })).toMatchObject({
      edit: { value: "hsl(0, 0%, 10%)" },
    });
    // More than brackets after it is still refused.
    expect(toStyleEdit({ ...m, valueJson: '"#000" "#fff"' })).toHaveProperty("reason");
  });

  it("takes null as a basemap option's default", () => {
    expect(
      toStyleEdit({
        ...blank,
        op: "setConfig",
        importId: "basemap",
        key: "theme",
        valueJson: "null",
      }),
    ).toEqual({ edit: { op: "setConfig", importId: "basemap", key: "theme", value: null } });
  });

  it("takes a text value written without JSON quotes", () => {
    const m = { ...blank, layer: "water", kind: "paint" as const, name: "fill-color" };
    for (const raw of ["hsl(215, 45%, 16%)", "hsla(220, 18%, 10%, 0.5)", "#1e3a8a", "round"])
      expect(toStyleEdit({ ...m, valueJson: raw }), raw).toMatchObject({ edit: { value: raw } });
    // Numbers, booleans and null stay what they are.
    for (const [raw, value] of [
      ["2", 2],
      ["false", false],
      ["null", null],
    ] as const)
      expect(toStyleEdit({ ...m, valueJson: raw })).toMatchObject({ edit: { value } });
    expect(toStyleEdit({ ...m, valueJson: '["interpolate", [' })).toHaveProperty("reason");
  });

  it("limits an answer to MAX_EDITS edits", () => {
    expect(
      modelAnswer.safeParse({ summary: "", edits: Array(MAX_EDITS + 1).fill(blank) }).success,
    ).toBe(false);
  });
});

describe("mergeParts", () => {
  it("keeps one edit per target, the later part's, in the later position", () => {
    const water1 = {
      op: "setProperty",
      layer: "water",
      kind: "paint",
      name: "fill-color",
      value: "#111",
    } as const;
    const water2 = { ...water1, value: "#222" };
    const road = { op: "setVisibility", layer: "road", visible: false } as const;
    const fog = { op: "setRoot", key: "fog", value: null } as const;
    expect(
      mergeParts([
        [water1, road],
        [fog, water2],
      ]),
    ).toEqual([road, fog, water2]);
  });
});

describe("whole-map edits", () => {
  it("become adjustColors / recolor / scaleSizes / setFontFamily with their scope", () => {
    expect(
      toStyleEdit({
        ...blank,
        op: "adjustColors",
        scopeGroups: ["Water"],
        hue: 20,
        tintColor: "#ff9a3c",
        tintAmount: 0.1,
      }),
    ).toEqual({
      edit: {
        op: "adjustColors",
        scope: { groups: ["Water"] },
        hue: 20,
        tint: { color: "#ff9a3c", amount: 0.1 },
      },
    });
    // No scope named: the whole map (no scope key at all).
    expect(toStyleEdit({ ...blank, op: "adjustColors", scopeGroups: [], lightness: 0.8 })).toEqual({
      edit: { op: "adjustColors", lightness: 0.8 },
    });
    expect(
      toStyleEdit({ ...blank, op: "recolor", fromColor: "#00f", toColor: "#088", tolerance: 40 }),
    ).toEqual({ edit: { op: "recolor", from: "#00f", to: "#088", tolerance: 40 } });
    expect(
      toStyleEdit({
        ...blank,
        op: "scaleSizes",
        sizeProperty: "line-width",
        factor: 1.4,
        scopeLayers: ["road"],
      }),
    ).toEqual({
      edit: { op: "scaleSizes", scope: { layers: ["road"] }, property: "line-width", factor: 1.4 },
    });
    expect(toStyleEdit({ ...blank, op: "setFontFamily", family: "Roboto" })).toEqual({
      edit: { op: "setFontFamily", family: "Roboto" },
    });
  });

  it("says what's missing", () => {
    expect(toStyleEdit({ ...blank, op: "adjustColors" })).toHaveProperty("reason");
    expect(toStyleEdit({ ...blank, op: "recolor", fromColor: "#00f" })).toHaveProperty("reason");
    expect(toStyleEdit({ ...blank, op: "scaleSizes", factor: 2 })).toHaveProperty("reason");
    expect(toStyleEdit({ ...blank, op: "scaleSizes", sizeProperty: "line-width" })).toHaveProperty(
      "reason",
    );
    expect(toStyleEdit({ ...blank, op: "setFontFamily" })).toHaveProperty("reason");
  });

  it("are told apart by where they apply, so parts don't overwrite each other", () => {
    const water: StyleEdit = { op: "adjustColors", scope: { groups: ["Water"] }, hue: 10 };
    const roads: StyleEdit = { op: "adjustColors", scope: { groups: ["Roads"] }, hue: 10 };
    expect(targetOf(water)).not.toBe(targetOf(roads));
    expect(mergeParts([[water], [roads]])).toHaveLength(2);
    // Same scope again: the later one wins.
    expect(mergeParts([[water], [{ ...water, hue: 30 }]])).toEqual([{ ...water, hue: 30 }]);
  });

  it("go before the specific edits that refine them", () => {
    const set = {
      op: "setProperty",
      layer: "water",
      kind: "paint",
      name: "fill-color",
      value: "#0b1f3a",
    } as const;
    const warm = { op: "adjustColors", tint: { color: "#ff9a3c", amount: 0.1 } } as const;
    expect(mergeParts([[set], [warm]])).toEqual([warm, set]);
  });
});
