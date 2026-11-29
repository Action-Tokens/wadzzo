import type { Feature, GeoJsonProperties, Geometry } from "geojson";

import type { DrawFeature, DrawLayer, MapDoc } from "./doc";
import { MAP_LIMITS } from "./limits";

/**
 * Drawn content helpers shared by the editor and its tests (docs/map-editor §8.5).
 */

/** A short random id that is safe in style ids (`wz-draw-${id}-fill`). */
export function drawId(prefix = ""): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

export function newDrawLayer(doc: Pick<MapDoc, "drawings">, name?: string): DrawLayer {
  const used = new Set(doc.drawings.map((l) => l.name));
  let n = doc.drawings.length + 1;
  while (!name && used.has(`Drawing ${n}`)) n++;
  return {
    id: drawId("l"),
    name: name ?? `Drawing ${n}`,
    visible: true,
    locked: false,
    style: { light: {} },
    features: [],
  };
}

export const countFeatures = (doc: Pick<MapDoc, "drawings">) =>
  doc.drawings.reduce((n, l) => n + l.features.length, 0);

export const findFeature = (doc: Pick<MapDoc, "drawings">, layerId: string, featureId: string) =>
  doc.drawings.find((l) => l.id === layerId)?.features.find((f) => f.properties.id === featureId);

const SUPPORTED = new Set([
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
]);

/** The first non-empty string among these property names. */
function pick(props: GeoJsonProperties, keys: string[]): string | undefined {
  for (const k of keys) {
    const v: unknown = props?.[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return undefined;
}

export type ImportResult = { features: DrawFeature[]; skipped: number };

/**
 * GeoJSON (a FeatureCollection, a Feature or a bare geometry) → draw features. Geometry
 * collections are flattened; unsupported or empty geometries are skipped. `name`/`title` become
 * the label and `description`/`note` the note. At most `room` features are taken.
 */
export function importGeoJSON(
  input: unknown,
  room: number = MAP_LIMITS.featuresPerMap,
): ImportResult {
  const out: DrawFeature[] = [];
  let skipped = 0;
  const addGeometry = (geometry: Geometry | null | undefined, props: GeoJsonProperties) => {
    if (!geometry) return void skipped++;
    if (geometry.type === "GeometryCollection") {
      for (const g of geometry.geometries) addGeometry(g, props);
      return;
    }
    if (
      !SUPPORTED.has(geometry.type) ||
      !("coordinates" in geometry) ||
      !geometry.coordinates.length
    )
      return void skipped++;
    if (out.length >= room) return void skipped++;
    const label = pick(props, ["name", "Name", "title", "label"]);
    const note = pick(props, ["description", "desc", "note", "notes"]);
    out.push({
      type: "Feature",
      geometry,
      properties: {
        id: drawId("f"),
        ...(label ? { label: label.slice(0, 200) } : {}),
        ...(note ? { note: note.slice(0, 2000) } : {}),
      },
    });
  };
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return void skipped++;
    const n = node as {
      type?: string;
      features?: unknown[];
      geometry?: Geometry;
      properties?: GeoJsonProperties;
    };
    if (n.type === "FeatureCollection" && Array.isArray(n.features)) n.features.forEach(walk);
    else if (n.type === "Feature") addGeometry(n.geometry, n.properties ?? null);
    else if (typeof n.type === "string") addGeometry(n as Geometry, null);
    else skipped++;
  };
  walk(input);
  return { features: out, skipped };
}

/** Rounds coordinates to 7 decimals (≈1 cm): smaller drafts, same map. */
export function roundGeometry<G extends Geometry>(geometry: G): G {
  const r = (c: unknown): unknown =>
    typeof c === "number" ? Math.round(c * 1e7) / 1e7 : Array.isArray(c) ? c.map(r) : c;
  if (!("coordinates" in geometry)) return geometry;
  return { ...geometry, coordinates: r(geometry.coordinates) };
}

export type { Feature };

/**
 * What to show when a viewer taps a drawn feature (props of a rendered `wz-draw-*` feature):
 * null when it has no note, so taps on plain shapes do nothing.
 */
export function drawPopupInfo(
  props: Record<string, unknown> | null | undefined,
): { title?: string; note: string } | null {
  const note = typeof props?.note === "string" ? props.note.trim() : "";
  if (!note) return null;
  const title =
    typeof props?.label === "string" && props.label.trim() ? props.label.trim() : undefined;
  return { ...(title ? { title } : {}), note };
}
