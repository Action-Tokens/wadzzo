import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { describe, expect, it } from "vitest";

import type { StyleEdit } from "@wadzzo/agent-contract";

import { applyStyleEdit } from "../ai-edits";
import {
  contrastRatio,
  deltaE,
  labelContrast,
  LABEL_CONTRAST,
  qualityIssues,
  valueOutputs,
} from "../ai-quality";

const rgb = (hex: string) => ({
  r: parseInt(hex.slice(1, 3), 16) / 255,
  g: parseInt(hex.slice(3, 5), 16) / 255,
  b: parseInt(hex.slice(5, 7), 16) / 255,
});

type Paint = Record<string, unknown>;
function style(o: { land?: string; water?: string; label?: Paint; road?: string; case?: string }) {
  return {
    version: 8,
    sources: {},
    layers: [
      { id: "land", type: "background", paint: { "background-color": o.land ?? "#f2efe9" } },
      { id: "water", type: "fill", source: "x", paint: { "fill-color": o.water ?? "#75cff0" } },
      {
        id: "road-primary-case",
        type: "line",
        source: "x",
        paint: { "line-color": o.case ?? "#b0a8a0" },
      },
      {
        id: "road-primary",
        type: "line",
        source: "x",
        paint: { "line-color": o.road ?? "#ffffff" },
      },
      {
        id: "place-label",
        type: "symbol",
        source: "x",
        layout: { "text-field": ["get", "name"] },
        paint: { "text-color": "#333333", ...o.label },
      },
      {
        id: "water-point-label",
        type: "symbol",
        source: "x",
        layout: { "text-field": ["get", "name"] },
        paint: { "text-color": "#0b3a5a" },
      },
    ],
  } as unknown as StyleSpecification;
}

const withFix = (s: StyleSpecification, fix: StyleEdit[]) => {
  const next = structuredClone(s);
  for (const e of fix) expect(applyStyleEdit(next, e)).toBe(null);
  return next;
};

describe("contrast and colour difference", () => {
  it("matches WCAG's figures", () => {
    expect(contrastRatio(rgb("#000000"), rgb("#ffffff"))).toBeCloseTo(21, 5);
    expect(contrastRatio(rgb("#777777"), rgb("#ffffff"))).toBeCloseTo(4.48, 2);
    expect(deltaE(rgb("#ff0000"), rgb("#ff0000"))).toBe(0);
    expect(deltaE(rgb("#000000"), rgb("#ffffff"))).toBeCloseTo(100, 0);
  });

  it("reads the outputs of expressions, not their inputs", () => {
    expect(
      valueOutputs(["interpolate", ["linear"], ["zoom"], 5, "#111111", 12, "#222222"]),
    ).toEqual(["#111111", "#222222"]);
    expect(valueOutputs(["match", ["get", "class"], "park", "#00ff00", "#cccccc"])).toEqual([
      "#00ff00",
      "#cccccc",
    ]);
  });
});

describe("labelContrast", () => {
  it("reads labels against the land, and water labels against the water", () => {
    const reads = labelContrast(style({}));
    expect(reads.find((r) => r.layer.id === "place-label")!.ratio).toBeGreaterThan(LABEL_CONTRAST);
    const water = reads.find((r) => r.layer.id === "water-point-label")!;
    expect(water.ratio).toBeCloseTo(contrastRatio(rgb("#0b3a5a"), rgb("#75cff0")), 5);
  });

  it("skips text drawn on its own icon, like a road shield", () => {
    const s = style({});
    s.layers.push({
      id: "road-number-shield",
      type: "symbol",
      source: "x",
      layout: { "text-field": ["get", "ref"] },
      paint: { "text-color": "#f2efe9" },
    } as never);
    expect(labelContrast(s).map((r) => r.layer.id)).not.toContain("road-number-shield");
  });

  it("counts a halo that carries the text", () => {
    const dark = { land: "#202020", label: { "text-color": "#333333" } };
    const bare = labelContrast(style(dark)).find((r) => r.layer.id === "place-label")!;
    const haloed = labelContrast(
      style({
        ...dark,
        label: { "text-color": "#333333", "text-halo-color": "#ffffff", "text-halo-width": 1 },
      }),
    ).find((r) => r.layer.id === "place-label")!;
    expect(bare.ratio).toBeLessThan(2);
    expect(haloed.ratio).toBeGreaterThan(LABEL_CONTRAST);
  });
});

describe("qualityIssues", () => {
  it("finds nothing when the changes keep things readable and apart", () => {
    expect(qualityIssues(style({}), style({ water: "#a0dcf4" }))).toEqual([]);
  });

  it("flags labels a darker land made hard to read, with a fix that passes", () => {
    const after = style({ land: "#2a2a2a" });
    const [issue] = qualityIssues(style({}), after);
    expect(issue?.id).toBe("labels");
    expect(issue?.layers).toEqual(["place-label"]);
    expect(issue?.title).toBe("1 label layer is hard to read");
    const fixed = withFix(after, issue!.fix);
    expect(qualityIssues(style({}), fixed)).toEqual([]);
    expect(
      labelContrast(fixed).find((r) => r.layer.id === "place-label")!.ratio,
    ).toBeGreaterThanOrEqual(LABEL_CONTRAST);
  });

  it("fixes only the failing outputs of an expression", () => {
    const after = style({
      land: "#2a2a2a",
      label: { "text-color": ["match", ["get", "class"], "city", "#eeeeee", "#333333"] },
    });
    const [issue] = qualityIssues(style({}), after);
    const edit = issue!.fix[0] as { value: unknown[] };
    expect(edit.value[3]).toBe("#eeeeee");
    expect(edit.value[4]).not.toBe("#333333");
  });

  it("doesn't flag what was already that way before the changes", () => {
    const already = style({ land: "#2a2a2a" });
    expect(qualityIssues(already, style({ land: "#2b2b2b" }))).toEqual([]);
  });

  it("flags water that now looks like the land, and fixes it", () => {
    const after = style({ water: "#f0ede8" });
    const issue = qualityIssues(style({}), after).find((i) => i.id === "water-land");
    expect(issue?.title).toBe("Water and land look almost the same");
    expect(qualityIssues(style({}), withFix(after, issue!.fix))).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ id: "water-land" })]),
    );
  });

  it("flags main roads that now blend into the land, casing included", () => {
    const after = style({ road: "#f2efe9", case: "#f2efe9" });
    const issue = qualityIssues(style({}), after).find((i) => i.id === "roads-land");
    expect(issue?.layers).toEqual(["road-primary"]);
    expect(qualityIssues(style({}), withFix(after, issue!.fix))).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ id: "roads-land" })]),
    );
    // A clear casing keeps the road visible.
    expect(qualityIssues(style({}), style({ road: "#f2efe9" }))).toEqual([]);
  });

  it("checks nothing on a map without its own land (an imported basemap)", () => {
    const s = { version: 8, sources: {}, layers: [] } as unknown as StyleSpecification;
    expect(qualityIssues(s, s)).toEqual([]);
  });
});
