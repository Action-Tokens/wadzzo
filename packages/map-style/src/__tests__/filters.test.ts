import { describe, expect, it } from "vitest";

import type { StyleSpecification } from "../doc";
import {
  parseFilter,
  setLayerFilter,
  setLayerType,
  setLayerZoomRange,
  writeFilter,
  type FilterForm,
} from "../filters";

const roundTrip = (f: unknown) => writeFilter(parseFilter(f)!);

describe("filters", () => {
  it("reads no filter as no conditions, and writes none back", () => {
    expect(parseFilter(undefined)).toEqual({ combine: "all", conditions: [] });
    expect(writeFilter({ combine: "all", conditions: [] })).toBeUndefined();
  });

  it("reads expression comparisons, geometry type, has and match", () => {
    expect(parseFilter(["==", ["get", "class"], "park"])).toEqual({
      combine: "all",
      conditions: [{ field: "class", op: "==", value: "park" }],
    });
    expect(parseFilter(["==", ["geometry-type"], "Polygon"])!.conditions[0]).toEqual({
      field: "$type",
      op: "==",
      value: "Polygon",
    });
    expect(parseFilter(["!", ["has", "name"]])!.conditions[0]).toEqual({
      field: "name",
      op: "!has",
    });
    expect(
      parseFilter(["match", ["get", "class"], ["a", "b"], true, false])!.conditions[0],
    ).toEqual({ field: "class", op: "in", value: ["a", "b"] });
    expect(parseFilter(["match", ["get", "class"], "a", false, true])!.conditions[0]).toEqual({
      field: "class",
      op: "!in",
      value: ["a"],
    });
  });

  it("reads legacy filters and writes them as expressions", () => {
    expect(roundTrip(["==", "class", "park"])).toEqual(["==", ["get", "class"], "park"]);
    expect(roundTrip(["in", "class", "a", "b"])).toEqual([
      "match",
      ["get", "class"],
      ["a", "b"],
      true,
      false,
    ]);
  });

  it("round-trips all / any groups", () => {
    const f = ["any", ["==", ["get", "class"], "park"], [">=", ["get", "rank"], 3]];
    expect(roundTrip(f)).toEqual(f);
    const all = ["all", ["has", "name"], ["<", ["get", "rank"], 10]];
    expect(roundTrip(all)).toEqual(all);
  });

  it("gives up (null) on filters the form can't show", () => {
    expect(parseFilter(["all", ["within", {}]])).toBeNull();
    expect(parseFilter(["==", ["get", "a"], ["get", "b"]])).toBeNull();
    expect(parseFilter(["match", ["get", "class"], ["a"], 1, 0])).toBeNull();
  });

  it("writes an empty 'is one of' as matching nothing (match needs a label)", () => {
    const form: FilterForm = { combine: "all", conditions: [{ field: "k", op: "in", value: [] }] };
    expect(writeFilter(form)).toEqual(["boolean", false]);
  });
});

describe("select data edits", () => {
  const style = (): StyleSpecification => ({
    version: 8,
    sources: {},
    layers: [
      {
        id: "a",
        type: "line",
        source: "s",
        minzoom: 5,
        paint: { "line-color": "#000", "line-width": 2 },
        layout: { "line-cap": "round", visibility: "none" },
      },
    ],
  });

  it("sets and clears a filter", () => {
    const s = style();
    setLayerFilter(s, "a", ["has", "x"]);
    expect(s.layers[0]).toMatchObject({ filter: ["has", "x"] });
    setLayerFilter(s, "a", undefined);
    expect("filter" in s.layers[0]!).toBe(false);
  });

  it("keeps the zoom extent tidy (0 and 24 are the defaults)", () => {
    const s = style();
    setLayerZoomRange(s, "a", 0, 18);
    expect(s.layers[0]).toMatchObject({ maxzoom: 18 });
    expect("minzoom" in s.layers[0]!).toBe(false);
    setLayerZoomRange(s, "a", 3, 24);
    expect(s.layers[0]).toMatchObject({ minzoom: 3 });
    expect("maxzoom" in s.layers[0]!).toBe(false);
  });

  it("changes type, dropping properties the new type doesn't have (but not visibility)", () => {
    const s = style();
    setLayerType(s, "a", "fill");
    expect(s.layers[0]).toMatchObject({ type: "fill", layout: { visibility: "none" } });
    expect("paint" in s.layers[0]!).toBe(false);
  });
});
