import type { SourceSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { isReservedId } from "./doc";

/**
 * The editor's data sources (docs/map-editor Phase 7): what a map's layers draw from. Sources are
 * added, renamed and removed in light and dark together, so a layer works in both.
 */

export const SOURCE_KINDS = ["vector", "raster", "raster-dem", "geojson"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SOURCE_KIND_NAMES: Record<SourceKind, string> = {
  vector: "Vector tiles",
  raster: "Raster tiles (images)",
  "raster-dem": "Elevation (raster DEM)",
  geojson: "GeoJSON",
};

export type SourceInput = {
  kind: SourceKind;
  /** A Mapbox tileset id, a mapbox:// URL, a TileJSON URL, a {z}/{x}/{y} template, or (GeoJSON) a file URL. */
  url: string;
  tileSize?: number;
  minzoom?: number;
  maxzoom?: number;
};

const ID = /^[A-Za-z0-9][\w.-]{0,63}$/;
const TILESET_ID = /^[\w-]+\.[\w.-]+$/;

/** Why `id` can't name a new source in `style` (null when it can). */
export function sourceIdProblem(style: StyleSpecification, id: string): string | null {
  if (!ID.test(id)) return "Use letters, numbers, dots, dashes or underscores (up to 64)";
  if (isReservedId(id)) return `"${id}" is reserved for drawings`;
  if (style.sources[id]) return `There's already a source called ${id}`;
  return null;
}

/** A source spec from what the person typed, or why it can't be one. */
export function makeSource(input: SourceInput): { spec: SourceSpecification } | { reason: string } {
  const url = input.url.trim();
  if (!url) return { reason: "Give the data's address" };
  const range = {
    ...(input.minzoom !== undefined ? { minzoom: input.minzoom } : {}),
    ...(input.maxzoom !== undefined ? { maxzoom: input.maxzoom } : {}),
  };
  if (input.kind === "geojson") {
    if (!url.startsWith("https://"))
      return { reason: "Upload a GeoJSON file, or give an https:// link" };
    return {
      spec: {
        type: "geojson",
        data: url,
        ...(input.maxzoom !== undefined ? { maxzoom: input.maxzoom } : {}),
      },
    };
  }
  const tileSize =
    input.kind === "vector"
      ? {}
      : { tileSize: input.tileSize ?? (input.kind === "raster-dem" ? 512 : 256) };
  let where: { url: string } | { tiles: string[] };
  if (url.startsWith("mapbox://")) where = { url };
  else if (TILESET_ID.test(url)) where = { url: `mapbox://${url}` };
  else if (url.startsWith("https://"))
    where =
      url.includes("{z}") && url.includes("{x}") && url.includes("{y}")
        ? { tiles: [url] }
        : { url };
  else return { reason: "Use a Mapbox tileset id (owner.tileset), mapbox:// or https:// address" };
  return { spec: { type: input.kind, ...where, ...tileSize, ...range } as SourceSpecification };
}

/** Where a source's data comes from, in one line. */
export function sourceAddress(spec: SourceSpecification): string {
  const s = spec as { url?: string; tiles?: string[]; data?: unknown; urls?: string[] };
  if (s.url) return s.url;
  if (s.tiles?.[0]) return s.tiles[0];
  if (typeof s.data === "string") return s.data;
  if (s.data && typeof s.data === "object") {
    const n = (s.data as { features?: unknown[] }).features?.length;
    return n === undefined ? "Data in the map" : `${n} feature${n === 1 ? "" : "s"} in the map`;
  }
  if (s.urls?.[0]) return s.urls[0];
  return "";
}

/** The source's address as the edit form shows it (a mapbox:// tileset as its id). */
export function sourceInputOf(spec: SourceSpecification): SourceInput | null {
  if (!(SOURCE_KINDS as readonly string[]).includes(spec.type)) return null;
  const s = spec as { tileSize?: number; minzoom?: number; maxzoom?: number };
  const address = sourceAddress(spec);
  return {
    kind: spec.type as SourceKind,
    url: address.startsWith("mapbox://") && !address.includes("/", 9) ? address.slice(9) : address,
    ...(s.tileSize !== undefined ? { tileSize: s.tileSize } : {}),
    ...(s.minzoom !== undefined ? { minzoom: s.minzoom } : {}),
    ...(s.maxzoom !== undefined ? { maxzoom: s.maxzoom } : {}),
  };
}

/** What uses a source: its layers' ids, and "terrain" when 3D terrain is raised from it. */
export function sourceUsers(style: StyleSpecification, id: string): string[] {
  const users = style.layers.filter((l) => "source" in l && l.source === id).map((l) => l.id);
  const terrain = (style as { terrain?: { source?: string } }).terrain;
  if (terrain?.source === id) users.push("terrain");
  return users;
}

export type SourceRow = { id: string; type: string; address: string; users: string[] };

/** The map's own sources (drawings' are left out: the drawing tools manage those). */
export function listSources(style: StyleSpecification): SourceRow[] {
  return Object.entries(style.sources)
    .filter(([id]) => !isReservedId(id))
    .map(([id, spec]) => ({
      id,
      type: spec.type,
      address: sourceAddress(spec),
      users: sourceUsers(style, id),
    }));
}

export function addSource(style: StyleSpecification, id: string, spec: SourceSpecification) {
  style.sources[id] = JSON.parse(JSON.stringify(spec)) as SourceSpecification;
}

/** Removes an unused source; the reason when something still uses it. */
export function removeSource(style: StyleSpecification, id: string): string | null {
  const users = sourceUsers(style, id);
  if (users.length) return `Still used by ${users.join(", ")}`;
  delete style.sources[id];
  return null;
}

/** Renames a source and points its layers (and terrain) at the new name. */
export function renameSource(style: StyleSpecification, from: string, to: string): string | null {
  if (!style.sources[from]) return `There's no source called ${from}`;
  if (from === to) return null;
  const problem = sourceIdProblem(style, to);
  if (problem) return problem;
  // Keep the order of the sources object.
  style.sources = Object.fromEntries(
    Object.entries(style.sources).map(([k, v]) => [k === from ? to : k, v]),
  );
  for (const l of style.layers) if ("source" in l && l.source === from) l.source = to;
  const terrain = (style as { terrain?: { source?: string } }).terrain;
  if (terrain?.source === from) terrain.source = to;
  return null;
}

/* ---------------------------------------------- style settings -------------------------------- */

/** Fonts every Mapbox style can use. */
export const MAPBOX_GLYPHS = "mapbox://fonts/mapbox/{fontstack}/{range}.pbf";

/** Why a glyphs URL can't be used (null when it can). */
export function glyphsProblem(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  if (!u.includes("{fontstack}") || !u.includes("{range}"))
    return "A font address needs {fontstack} and {range}";
  if (!/^(mapbox|https):\/\//.test(u)) return "Use a mapbox:// or https:// address";
  return null;
}

/** Why a sprite URL can't be used (null when it can). */
export function spriteProblem(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  if (!/^(mapbox:\/\/sprites\/|https:\/\/)/.test(u))
    return "Use mapbox://sprites/owner/style or an https:// address";
  if (/\.(png|json)$/i.test(u)) return "Leave out .png / .json (the map adds them)";
  return null;
}

/** Basemaps a map can import (Mapbox Standard and its satellite version). */
export const IMPORTABLE_BASEMAPS = [
  { url: "mapbox://styles/mapbox/standard", name: "Mapbox Standard" },
  { url: "mapbox://styles/mapbox/standard-satellite", name: "Mapbox Standard Satellite" },
] as const;
