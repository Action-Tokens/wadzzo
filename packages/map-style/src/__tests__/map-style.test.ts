import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { describe, expect, it } from "vitest";

import {
  buildMap,
  buildStyle,
  cleanImportedStyle,
  DEFAULT_MAP,
  isAllowedStyleUrl,
  layerVisibleOnMap,
  MAP_LIMITS,
  mapDocSchema,
  resolveDrawStyle,
  sanitizeDoc,
  styleApiUrl,
  validateDoc,
  validateStyle,
  type DrawLayer,
  type MapDoc,
} from "../index";

const classic = (): StyleSpecification => ({
  version: 8,
  sources: { composite: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" } },
  glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
  sprite: "mapbox://sprites/mapbox/streets-v12",
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#eee" } },
    {
      id: "water",
      type: "fill",
      source: "composite",
      "source-layer": "water",
      paint: { "fill-color": "#0af" },
    },
  ],
});

const standard = (): StyleSpecification => ({
  version: 8,
  imports: [
    { id: "basemap", url: "mapbox://styles/mapbox/standard", config: { lightPreset: "night" } },
  ],
  sources: {},
  layers: [],
});

const drawLayer = (over: Partial<DrawLayer> = {}): DrawLayer => ({
  id: "zone",
  name: "Zones",
  visible: true,
  locked: false,
  style: { light: { fillColor: "#ff0000", lineColor: "#990000" }, dark: { fillColor: "#00ff00" } },
  features: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [90, 23],
            [90.1, 23],
            [90.1, 23.1],
            [90, 23],
          ],
        ],
      },
      properties: { id: "f1", label: "Park", note: "Open 9–5" },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [90, 23] },
      properties: { id: "f2", label: "Gate", style: { light: { pointColor: "#123456" } } },
    },
  ],
  ...over,
});

const doc = (over: Partial<MapDoc> = {}): MapDoc => ({
  schema: 1,
  template: "streets",
  styles: { light: classic(), dark: classic() },
  drawings: [drawLayer()],
  ...over,
});

describe("buildStyle", () => {
  it("appends a source and five layers per visible draw layer", () => {
    const s = buildStyle(doc(), "light");
    expect(Object.keys(s.sources)).toContain("wz-draw-zone");
    expect(s.layers.map((l) => l.id).slice(2)).toEqual([
      "wz-draw-zone-fill",
      "wz-draw-zone-line",
      "wz-draw-zone-circle",
      "wz-draw-zone-label",
      "wz-draw-zone-label-line",
    ]);
    expect(s.layers[2]).not.toHaveProperty("slot");
  });

  it("doesn't change the doc", () => {
    const d = doc();
    const before = JSON.stringify(d);
    buildStyle(d, "dark");
    expect(JSON.stringify(d)).toBe(before);
  });

  it("puts drawn layers in the top slot on Standard styles", () => {
    const s = buildStyle(doc({ styles: { light: standard(), dark: standard() } }), "light");
    expect(s.layers.every((l) => (l as { slot?: string }).slot === "top")).toBe(true);
  });

  it("skips hidden draw layers and ones the editor renders itself", () => {
    expect(
      buildStyle(doc({ drawings: [drawLayer({ visible: false })] }), "light").layers,
    ).toHaveLength(2);
    // Skipped (being edited): shapes left out, labels kept.
    expect(
      buildStyle(doc(), "light", { skipDrawLayers: ["zone"] }).layers.map((l) => l.id),
    ).toEqual([
      ...buildStyle(doc(), "light")
        .layers.slice(0, 2)
        .map((l) => l.id),
      "wz-draw-zone-label",
      "wz-draw-zone-label-line",
    ]);
  });

  it("resolves each feature's look per theme: dark falls back to light, overrides win", () => {
    const data = (theme: "light" | "dark") =>
      (
        buildStyle(doc(), theme).sources["wz-draw-zone"] as {
          data: { features: { properties: Record<string, unknown> }[] };
        }
      ).data.features;
    expect(data("light")[0]!.properties).toMatchObject({
      wzFillColor: "#ff0000",
      wzLineColor: "#990000",
      note: "Open 9–5",
    });
    expect(data("dark")[0]!.properties).toMatchObject({
      wzFillColor: "#00ff00",
      wzLineColor: "#990000",
    });
    expect(data("light")[1]!.properties).toMatchObject({ wzPointColor: "#123456" });
    expect(data("light")[1]!.properties).not.toHaveProperty("style");
  });

  it("buildMap carries both themes and the view", () => {
    const view = { center: [90, 23] as [number, number], zoom: 12, pitch: 0, bearing: 0 };
    const built = buildMap(doc({ view }));
    expect(built.view).toEqual(view);
    expect(built.light.layers).toHaveLength(7);
    expect(built.dark.layers).toHaveLength(7);
  });
});

describe("resolveDrawStyle", () => {
  it("uses defaults for keys nobody set", () => {
    expect(resolveDrawStyle({ light: {} }, "light").lineWidth).toBe(3);
    expect(resolveDrawStyle({ light: { lineWidth: 5 } }, "dark").lineWidth).toBe(5);
  });
});

describe("validate", () => {
  it("passes a good style, with drawn content", () => {
    expect(validateDoc(doc())).toEqual([]);
    expect(validateDoc(doc({ styles: { light: standard(), dark: standard() } }))).toEqual([]);
  });

  it("reports a bad property with its path and theme", () => {
    const d = doc();
    (d.styles.dark.layers[1] as { paint: Record<string, unknown> }).paint["fill-color"] = 42;
    const errors = validateDoc(d);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ theme: "dark", path: "layers[1].paint.fill-color" });
  });

  it("reports a layer pointing at a missing source", () => {
    const s = classic();
    (s.layers[1] as { source: string }).source = "nope";
    expect(validateStyle(s)[0]!.message).toMatch(/nope/);
  });
});

describe("sanitize", () => {
  it("allows mapbox and our own hosts only", () => {
    expect(isAllowedStyleUrl("mapbox://styles/mapbox/standard")).toBe(true);
    expect(isAllowedStyleUrl("https://api.mapbox.com/v4/x.json")).toBe(true);
    expect(isAllowedStyleUrl("https://a.tiles.mapbox.com/v4/{z}/{x}/{y}.png")).toBe(true);
    expect(isAllowedStyleUrl("https://evil.example/t.png")).toBe(false);
    expect(isAllowedStyleUrl("http://api.mapbox.com/x")).toBe(false);
    expect(isAllowedStyleUrl("https://api.mapbox.com.evil.example/x")).toBe(false);
    expect(isAllowedStyleUrl("https://b.s3.amazonaws.com/x.geojson", ["b.s3.amazonaws.com"])).toBe(
      true,
    );
  });

  it("doesn't mistake plain values for URLs, and allows inline images", () => {
    const d = doc();
    (d.styles.light.layers[1] as { filter?: unknown }).filter = [
      "!=",
      ["get", "type"],
      "building:part",
    ];
    d.styles.dark.imports = [
      {
        id: "basemap",
        url: "mapbox://styles/mapbox/standard",
        config: { "theme-data": "data:image/png;base64,iVBORw0KGgo=" },
      },
    ];
    expect(sanitizeDoc(d).problems).toEqual([]);
    expect(isAllowedStyleUrl("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
    d.styles.light.sources.js = { type: "geojson", data: "javascript:alert(1)" };
    expect(sanitizeDoc(d).problems).toHaveLength(1);
  });

  it("rejects a foreign tile URL", () => {
    const d = doc();
    d.styles.light.sources.evil = {
      type: "raster",
      tiles: ["https://track.example/{z}/{x}/{y}.png"],
    };
    const { problems } = sanitizeDoc(d);
    expect(problems).toEqual([
      expect.objectContaining({ theme: "light", path: "sources.evil.tiles[0]" }),
    ]);
  });

  it("rejects reserved ids in the styles", () => {
    const d = doc();
    d.styles.light.layers.push({ id: "wz-draw-x", type: "background" });
    d.styles.dark.sources["wz-pins"] = {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    };
    expect(sanitizeDoc(d).problems.map((p) => p.message)).toEqual([
      '"wz-draw-x" is a reserved layer id',
      '"wz-pins" is a reserved source id',
    ]);
  });

  it("drops oversized metadata but keeps small", () => {
    const d = doc();
    d.styles.light.metadata = { big: "x".repeat(MAP_LIMITS.metadataBytes + 1) };
    (d.styles.light.layers[0] as { metadata?: unknown }).metadata = { "mapbox:group": "a" };
    const out = sanitizeDoc(d);
    expect(out.problems).toEqual([]);
    expect(out.doc.styles.light.metadata).toBeUndefined();
    expect((out.doc.styles.light.layers[0] as { metadata?: unknown }).metadata).toEqual({
      "mapbox:group": "a",
    });
  });

  it("enforces the feature limit", () => {
    const layer = drawLayer();
    layer.features = Array.from({ length: MAP_LIMITS.featuresPerMap + 1 }, (_, i) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [90, 23] },
      properties: { id: `p${i}` },
    }));
    expect(sanitizeDoc(doc({ drawings: [layer] })).problems[0]!.message).toMatch(/up to 5000/);
  });

  it("cleans a Styles API response", () => {
    const fetched = {
      ...standard(),
      id: "abc",
      owner: "wadzzo",
      created: "x",
      imports: [
        {
          id: "basemap",
          url: "mapbox://styles/mapbox/standard",
          data: { version: 8, sources: {}, layers: [] },
        },
      ],
    } as unknown as StyleSpecification;
    const clean = cleanImportedStyle(fetched) as unknown as Record<string, unknown>;
    expect(clean.id).toBeUndefined();
    expect(clean.owner).toBeUndefined();
    expect((clean.imports as { data?: unknown }[])[0]!.data).toBeUndefined();
    expect(validateStyle(clean as unknown as StyleSpecification)).toEqual([]);
  });
});

describe("mapDocSchema", () => {
  it("round-trips a doc", () => {
    const d = doc({ view: { center: [90, 23], zoom: 12, pitch: 30, bearing: 0 } });
    expect(mapDocSchema.parse(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });

  it("refuses a doc that isn't one", () => {
    expect(() => mapDocSchema.parse({ schema: 2 })).toThrow();
    expect(() =>
      mapDocSchema.parse({ ...doc(), drawings: [{ ...drawLayer(), id: "bad id" }] }),
    ).toThrow();
  });
});

describe("layerVisibleOnMap (D6 + P3)", () => {
  it.each([
    [[], DEFAULT_MAP, true],
    [[], "m1", true],
    [["m1"], DEFAULT_MAP, false],
    [["m1"], "m1", true],
    [["m1"], "m2", false],
    [["m1", "m2"], "m2", true],
    // Default can be one of the maps: Default only, or Default and custom maps.
    [[DEFAULT_MAP], DEFAULT_MAP, true],
    [[DEFAULT_MAP], "m1", false],
    [[DEFAULT_MAP, "m1"], "m1", true],
    [[DEFAULT_MAP, "m1"], "m2", false],
  ] as const)("links %j on %s → %s", (links, active, shown) => {
    expect(layerVisibleOnMap(links, active)).toBe(shown);
  });
});

describe("styleApiUrl", () => {
  it("maps mapbox:// to the Styles API", () => {
    expect(styleApiUrl("mapbox://styles/wadzzo/abc", "pk.x")).toBe(
      "https://api.mapbox.com/styles/v1/wadzzo/abc?access_token=pk.x",
    );
    expect(() => styleApiUrl("https://x", "t")).toThrow();
  });
});
