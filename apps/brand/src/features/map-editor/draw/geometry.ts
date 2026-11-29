import turfArea from "@turf/area";
import turfLength from "@turf/length";
import type { Geometry } from "geojson";

type Bounds = [[number, number], [number, number]];

/** [[west, south], [east, north]] of a geometry (null when it has no coordinates). */
export function featureBounds(geometry: Geometry): Bounds | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  const walk = (c: unknown) => {
    if (Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number") {
      w = Math.min(w, c[0]);
      e = Math.max(e, c[0]);
      s = Math.min(s, c[1]);
      n = Math.max(n, c[1]);
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  if (geometry.type === "GeometryCollection")
    geometry.geometries.forEach((g) => walk("coordinates" in g ? g.coordinates : []));
  else walk(geometry.coordinates);
  return Number.isFinite(w)
    ? [
        [w, s],
        [e, n],
      ]
    : null;
}

/** "1.2 km", "350 m". */
export function formatLength(km: number) {
  return km >= 1 ? `${km.toFixed(km >= 10 ? 0 : 1)} km` : `${Math.round(km * 1000)} m`;
}

/** "2.4 km²", "1,200 m²", "3.1 ha". */
export function formatArea(m2: number) {
  if (m2 >= 1_000_000) return `${(m2 / 1_000_000).toFixed(m2 >= 10_000_000 ? 0 : 1)} km²`;
  if (m2 >= 10_000) return `${(m2 / 10_000).toFixed(1)} ha`;
  return `${Math.round(m2).toLocaleString()} m²`;
}

/** The measurement shown for a feature: length for lines, area + perimeter for areas. */
export function measure(geometry: Geometry): { label: string; value: string }[] {
  const f = { type: "Feature" as const, geometry, properties: {} };
  if (geometry.type === "LineString" || geometry.type === "MultiLineString")
    return [{ label: "Length", value: formatLength(turfLength(f, { units: "kilometers" })) }];
  if (geometry.type === "Polygon" || geometry.type === "MultiPolygon")
    return [
      { label: "Area", value: formatArea(turfArea(f)) },
      { label: "Perimeter", value: formatLength(turfLength(f, { units: "kilometers" })) },
    ];
  return [];
}
