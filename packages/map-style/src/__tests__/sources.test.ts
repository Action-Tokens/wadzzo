import { describe, expect, it } from "vitest";

import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { buildStyle } from "../build";
import { mapDocSchema } from "../schema";
import { cleanImportedStyle, sanitizeDoc } from "../sanitize";
import {
  addSource,
  glyphsProblem,
  listSources,
  makeSource,
  removeSource,
  renameSource,
  sourceIdProblem,
  sourceInputOf,
  spriteProblem,
} from "../sources";
import { newMapDoc } from "../templates";
import { validateStyle } from "../validate";

const style = (): StyleSpecification => ({
  version: 8,
  sources: {
    composite: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" },
    "mapbox-dem": {
      type: "raster-dem",
      url: "mapbox://mapbox.mapbox-terrain-dem-v1",
      tileSize: 512,
    },
  },
  terrain: { source: "mapbox-dem" },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#eee" } },
    { id: "water", type: "fill", source: "composite", "source-layer": "water" },
  ],
});

describe("data sources", () => {
  it("makes sources from what people type", () => {
    expect(makeSource({ kind: "vector", url: "mapbox.mapbox-streets-v8" })).toEqual({
      spec: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" },
    });
    expect(
      makeSource({
        kind: "raster",
        url: "https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.webp",
      }),
    ).toEqual({
      spec: {
        type: "raster",
        tiles: ["https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.webp"],
        tileSize: 256,
      },
    });
    expect(
      makeSource({ kind: "raster-dem", url: "mapbox://mapbox.mapbox-terrain-dem-v1", maxzoom: 14 }),
    ).toEqual({
      spec: {
        type: "raster-dem",
        url: "mapbox://mapbox.mapbox-terrain-dem-v1",
        tileSize: 512,
        maxzoom: 14,
      },
    });
    expect(makeSource({ kind: "geojson", url: "https://b.s3.amazonaws.com/x.geojson" })).toEqual({
      spec: { type: "geojson", data: "https://b.s3.amazonaws.com/x.geojson" },
    });
    expect(makeSource({ kind: "geojson", url: "http://x.com/a.json" })).toHaveProperty("reason");
    expect(makeSource({ kind: "vector", url: "not a url" })).toHaveProperty("reason");
  });

  it("shows a source back in the form it was typed", () => {
    expect(sourceInputOf({ type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" })).toEqual({
      kind: "vector",
      url: "mapbox.mapbox-streets-v8",
    });
  });

  it("lists sources with what uses them", () => {
    expect(listSources(style())).toEqual([
      {
        id: "composite",
        type: "vector",
        address: "mapbox://mapbox.mapbox-streets-v8",
        users: ["water"],
      },
      {
        id: "mapbox-dem",
        type: "raster-dem",
        address: "mapbox://mapbox.mapbox-terrain-dem-v1",
        users: ["terrain"],
      },
    ]);
  });

  it("checks new names", () => {
    expect(sourceIdProblem(style(), "parks")).toBeNull();
    expect(sourceIdProblem(style(), "composite")).toMatch(/already/);
    expect(sourceIdProblem(style(), "wz-draw-x")).toMatch(/reserved/);
    expect(sourceIdProblem(style(), "has space")).not.toBeNull();
  });

  it("renames a source everywhere it's used", () => {
    const s = style();
    expect(renameSource(s, "composite", "streets")).toBeNull();
    expect(Object.keys(s.sources)).toEqual(["streets", "mapbox-dem"]);
    expect(s.layers[1]).toMatchObject({ source: "streets" });
    expect(renameSource(s, "mapbox-dem", "dem")).toBeNull();
    expect((s as { terrain?: { source: string } }).terrain?.source).toBe("dem");
  });

  it("removes only unused sources", () => {
    const s = style();
    expect(removeSource(s, "composite")).toMatch(/water/);
    addSource(s, "extra", { type: "geojson", data: "https://b.s3.amazonaws.com/x.geojson" });
    expect(removeSource(s, "extra")).toBeNull();
    expect(s.sources.extra).toBeUndefined();
  });

  it("checks font and sprite addresses", () => {
    expect(glyphsProblem("mapbox://fonts/mapbox/{fontstack}/{range}.pbf")).toBeNull();
    expect(glyphsProblem("https://x/{fontstack}.pbf")).not.toBeNull();
    expect(spriteProblem("mapbox://sprites/mapbox/streets-v12")).toBeNull();
    expect(spriteProblem("https://x/sprite.png")).not.toBeNull();
  });
});

describe("sources on save", () => {
  it("keeps Mapbox and uploaded data, refuses other hosts", () => {
    const s = style();
    const add = (id: string, input: Parameters<typeof makeSource>[0]) => {
      const made = makeSource(input);
      if ("spec" in made) addSource(s, id, made.spec);
    };
    add("venues", { kind: "geojson", url: "https://bucket.s3.amazonaws.com/u/venues.geojson" });
    add("sat", { kind: "raster", url: "https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.webp" });
    add("evil", { kind: "raster", url: "https://evil.example/{z}/{x}/{y}.png" });
    const doc = newMapDoc("blank", { light: s, dark: structuredClone(s) });
    const { problems } = sanitizeDoc(doc, { extraHosts: ["bucket.s3.amazonaws.com"] });
    expect(problems.map((p) => p.path).join(" ")).toMatch(/evil/);
    expect(problems.map((p) => p.path).join(" ")).not.toMatch(/venues|sat\b/);
  });
});

describe("import → export round trip", () => {
  /** A style as Maputnik / Mapbox Studio exports it, account fields and all. */
  const exported = {
    version: 8,
    name: "Club map",
    metadata: { "maputnik:renderer": "mbgljs", "mapbox:autocomposite": true },
    center: [90.4, 23.8],
    zoom: 12,
    owner: "someone",
    id: "ckabc",
    created: "2024-01-01",
    modified: "2024-01-02",
    visibility: "private",
    draft: false,
    sprite: "mapbox://sprites/mapbox/streets-v12",
    glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
    projection: { name: "globe" },
    fog: { range: [0.5, 10], color: "#ffffff" },
    sources: {
      composite: { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" },
      hills: { type: "raster-dem", url: "mapbox://mapbox.mapbox-terrain-dem-v1", tileSize: 512 },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#f8f4f0" } },
      {
        id: "hillshade",
        type: "hillshade",
        source: "hills",
        paint: { "hillshade-exaggeration": 0.3 },
      },
      {
        id: "water",
        type: "fill",
        source: "composite",
        "source-layer": "water",
        metadata: { "mapbox:group": "water" },
        paint: { "fill-color": ["interpolate", ["linear"], ["zoom"], 0, "#a0c8f0", 12, "#7fb3e6"] },
      },
      {
        id: "roads",
        type: "line",
        source: "composite",
        "source-layer": "road",
        filter: ["match", ["get", "class"], ["primary", "secondary"], true, false],
        minzoom: 5,
        layout: { "line-cap": "round" },
        paint: { "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, 0.5, 18, 12] },
      },
      {
        id: "place-label",
        type: "symbol",
        source: "composite",
        "source-layer": "place_label",
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
        },
      },
    ],
  } as unknown as StyleSpecification;

  it("keeps everything but account fields and the camera", () => {
    const style = cleanImportedStyle(exported);
    const doc = newMapDoc("imported", { light: style, dark: structuredClone(style) });
    // The doc passes the server's schema and safety checks as uploaded.
    expect(mapDocSchema.safeParse(doc).success).toBe(true);
    expect(sanitizeDoc(doc).problems).toEqual([]);
    expect(validateStyle(buildStyle(doc, "light"))).toEqual([]);
    const {
      owner: _o,
      id: _i,
      created: _c,
      modified: _m,
      visibility: _v,
      draft: _d,
      center: _ce,
      zoom: _z,
      ...kept
    } = exported as unknown as Record<string, unknown>;
    expect(buildStyle(doc, "light")).toEqual(kept);
  });
});
