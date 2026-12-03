import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { describe, expect, it } from "vitest";

import {
  BASEMAP_GROUP,
  cleanPlan,
  MAX_PLAN_PARTS,
  planContextForAi,
  planGroupNames,
  SETTINGS_GROUP,
  styleForPart,
} from "../ai-plan";

const style = {
  version: 8,
  sources: {},
  layers: [
    { id: "land", type: "background" },
    { id: "water", type: "fill", source: "x" },
    { id: "road-primary", type: "line", source: "x" },
    { id: "road-street", type: "line", source: "x" },
    { id: "poi-label", type: "symbol", source: "x" },
    { id: "wz-draw-1", type: "fill", source: "x" },
  ],
} as unknown as StyleSpecification;

const standard = {
  ...style,
  imports: [{ id: "basemap", url: "mapbox://styles/mapbox/standard" }],
} as unknown as StyleSpecification;

describe("planContextForAi", () => {
  it("lists layer groups, not layers, and leaves drawings out", () => {
    const c = planContextForAi(style);
    expect(c.kind).toBe("classic");
    expect(c.layerGroups.map((g) => g.name)).toEqual([
      "Land",
      "Water",
      "Major roads",
      "Minor roads",
      "Points of interest",
    ]);
    expect(c.layerGroups.find((g) => g.name === "Water")).toMatchObject({
      layers: 1,
      types: ["fill"],
      examples: ["water"],
    });
    expect("basemapOptions" in c).toBe(false);
  });

  it("names the basemap options on Standard maps", () => {
    const c = planContextForAi(standard);
    expect(c.kind).toBe("standard");
    expect(c.basemapOptions).toContain("colorWater");
    expect(planGroupNames(standard)).toContain(BASEMAP_GROUP);
    expect(planGroupNames(style)).not.toContain(BASEMAP_GROUP);
  });
});

describe("cleanPlan", () => {
  it("keeps known groups (any case), drops unknown ones and empty parts, numbers parts", () => {
    const plan = cleanPlan(
      {
        summary: " A night look ",
        parts: [
          { title: "Water", instruction: "dark navy water", groups: ["water", "Nope"] },
          { title: "Empty", instruction: "  ", groups: ["Land"] },
          {
            title: "",
            instruction: "muted roads everywhere",
            groups: ["Major roads", "Minor roads"],
          },
          { title: "Fog", instruction: "soft fog", groups: [SETTINGS_GROUP.toUpperCase()] },
        ],
      },
      style,
      "night",
    );
    expect(plan).toEqual({
      summary: "A night look",
      parts: [
        { id: "p1", title: "Water", instruction: "dark navy water", groups: ["Water"] },
        {
          id: "p2",
          title: "muted roads everywhere",
          instruction: "muted roads everywhere",
          groups: ["Major roads", "Minor roads"],
        },
        { id: "p3", title: "Fog", instruction: "soft fog", groups: [SETTINGS_GROUP] },
      ],
    });
  });

  it("caps the number of parts", () => {
    const parts = Array.from({ length: 20 }, (_, i) => ({ title: `${i}`, instruction: `do ${i}` }));
    expect(cleanPlan({ parts }, style, "x").parts).toHaveLength(MAX_PLAN_PARTS);
  });

  it("falls back to one part for the whole request", () => {
    expect(cleanPlan({ summary: 3, parts: "nope" }, style, "make it pink").parts).toEqual([
      { id: "p1", title: "Your request", instruction: "make it pink", groups: [] },
    ]);
  });
});

describe("styleForPart", () => {
  it("keeps only the part's layer groups, and every layer when it lists none", () => {
    expect(styleForPart(style, ["Water", "Major roads"]).layers.map((l) => l.id)).toEqual([
      "water",
      "road-primary",
    ]);
    expect(styleForPart(style, [])).toBe(style);
    expect(styleForPart(standard, [BASEMAP_GROUP]).layers).toEqual([]);
    expect(styleForPart(standard, [BASEMAP_GROUP]).imports).toHaveLength(1);
  });
});
