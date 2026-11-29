import { describe, expect, it } from "vitest";

import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { checkStyleEdits, styleContextForAi } from "../ai-edits";
import { STANDARD_COMPONENTS, STANDARD_GROUPS, HIDDEN_STANDARD_KEYS } from "../standard-groups";
import { STANDARD_OPTION_SPECS, toConfigValue } from "../standard-options";

const standard = (): StyleSpecification => ({
  version: 8,
  sources: {},
  imports: [{ id: "basemap", url: "mapbox://styles/mapbox/standard", config: {} }],
  layers: [],
});

describe("Standard basemap option values", () => {
  it("knows every option the editor offers", () => {
    const offered = [...STANDARD_GROUPS, ...STANDARD_COMPONENTS]
      .flatMap((g) => g.keys)
      .filter((k) => k !== "theme-data" && !HIDDEN_STANDARD_KEYS.has(k));
    expect(offered.filter((k) => !(k in STANDARD_OPTION_SPECS))).toEqual([]);
  });

  it("puts small slips right", () => {
    expect(toConfigValue("show3dObjects", "false")).toEqual({ value: false });
    expect(toConfigValue("roadsBrightness", 2.5)).toEqual({ value: 1 });
    expect(toConfigValue("densityPointOfInterestLabels", "2")).toEqual({ value: 2 });
    expect(toConfigValue("lightPreset", "Night")).toEqual({ value: "night" });
    expect(toConfigValue("colorWater", " #012a4a ")).toEqual({ value: "#012a4a" });
    expect(toConfigValue("colorLand", "hsl(20, 20%, 95%)")).toEqual({
      value: "hsl(20, 20%, 95%)",
    });
  });

  it("refuses what the map would silently ignore, saying what's allowed", () => {
    for (const [key, value] of [
      ["lightPreset", "evening"],
      ["theme", "custom"],
      ["roadsBrightness", ["interpolate", ["linear"], ["zoom"], 10, 0.5, 16, 1]],
      ["colorWater", "#12345"],
      ["show3dObjects", "yes"],
      ["roadWidth", 2],
    ] as const)
      expect(toConfigValue(key, value), key).toHaveProperty("reason");
    expect(toConfigValue("lightPreset", "evening")).toEqual({
      reason: expect.stringContaining('"dusk"') as string,
    });
  });

  it("hands the corrected value to the editor", () => {
    const { ok, skipped } = checkStyleEdits(standard(), [
      { op: "setConfig", importId: "basemap", key: "roadsBrightness", value: 3 },
      { op: "setConfig", importId: "basemap", key: "lightPreset", value: "evening" },
    ]);
    expect(ok).toEqual([
      { op: "setConfig", importId: "basemap", key: "roadsBrightness", value: 1 },
    ]);
    expect(skipped).toHaveLength(1);
  });

  it("resets an option to its default with null", () => {
    const style = standard();
    (style.imports![0] as { config: object }).config = { theme: "faded", lightPreset: "day" };
    const { ok, style: after } = checkStyleEdits(style, [
      { op: "setConfig", importId: "basemap", key: "theme", value: null },
    ]);
    expect(ok).toHaveLength(1);
    expect((after.imports![0] as { config: object }).config).toEqual({ lightPreset: "day" });
  });

  it("leaves out edits that change nothing", () => {
    const style = standard();
    (style.imports![0] as { config: object }).config = { lightPreset: "day" };
    const result = checkStyleEdits(style, [
      { op: "setConfig", importId: "basemap", key: "lightPreset", value: "day" },
    ]);
    expect(result).toMatchObject({ ok: [], skipped: [] });
    expect(result.unchanged).toHaveLength(1);
  });

  it("tells the model what each option takes", () => {
    expect(styleContextForAi(standard()).configOptions).toMatchObject({
      roadsBrightness: "one number from 0 to 1",
      show3dObjects: "true or false",
    });
  });
});
