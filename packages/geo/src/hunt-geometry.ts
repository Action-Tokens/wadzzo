/**
 * Geometry for map hunts: an ordered set of stops and the path between them
 * (see docs/hunts). Pure functions (no map library), so the brand portal, the
 * fan apps and the tests share them.
 *
 * A hunt's path is kept as one line per section (stop → next stop), each a list
 * of [lng, lat] points in Mapbox order, so one section can be re-routed or
 * switched to a straight line without touching the rest.
 */

import type { Feature, FeatureCollection, LineString } from "geojson";

import { haversineMetres, type LatLng } from "./map-geometry";

/** One section of a path: [lng, lat] points from one stop to the next. */
export type HuntSection = [number, number][];

/** What drawing a hunt needs. */
export type HuntLine = {
  id: string;
  /** Any CSS colour Mapbox reads (hex, rgb(), hsl()). */
  color: string;
  /** Not published yet: drawn dashed. */
  draft: boolean;
  /** Stops are collected in order: drawn with direction arrows. */
  ordered: boolean;
  sections: HuntSection[];
};

/** Properties every hunt line carries, for the map's style rules to read. */
export type HuntLineProps = Pick<HuntLine, "id" | "color" | "draft" | "ordered">;

const toPoint = ([lng, lat]: [number, number]): LatLng => ({ lat, lng });

/** Straight sections between stops in order (the path before any routing). */
export function straightSections(stops: LatLng[]): HuntSection[] {
  const sections: HuntSection[] = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    sections.push([
      [a.lng, a.lat],
      [b.lng, b.lat],
    ]);
  }
  return sections;
}

/** Length of one section in metres. */
export function sectionMetres(section: HuntSection): number {
  let metres = 0;
  for (let i = 1; i < section.length; i++)
    metres += haversineMetres(toPoint(section[i - 1]!), toPoint(section[i]!));
  return metres;
}

/** Length of a whole path in metres. */
export function pathMetres(sections: HuntSection[]): number {
  return sections.reduce((sum, s) => sum + sectionMetres(s), 0);
}

/** About how long a path takes to walk, in minutes (~4.8 km/h): hunts are walked. */
export function estimateMinutes(metres: number): number {
  return Math.max(1, Math.round(metres / 80));
}

/**
 * The sections joined into one line (each section starts where the last ended,
 * so the shared point is kept once). Null when there is nothing to draw.
 */
export function joinSections(sections: HuntSection[]): [number, number][] | null {
  const line: [number, number][] = [];
  for (const s of sections) {
    for (const [i, p] of s.entries()) {
      const last = line[line.length - 1];
      if (i === 0 && last?.[0] === p[0] && last[1] === p[1]) continue;
      line.push(p);
    }
  }
  return line.length >= 2 ? line : null;
}

/** Hunts as a GeoJSON collection for a map source: one line per hunt, styled by its properties. */
export function huntsToFeatures(hunts: HuntLine[]): FeatureCollection<LineString, HuntLineProps> {
  const features: Feature<LineString, HuntLineProps>[] = [];
  for (const t of hunts) {
    const coordinates = joinSections(t.sections);
    if (!coordinates) continue;
    features.push({
      type: "Feature",
      properties: { id: t.id, color: t.color, draft: t.draft, ordered: t.ordered },
      geometry: { type: "LineString", coordinates },
    });
  }
  return { type: "FeatureCollection", features };
}

/**
 * A short walking order through `points`: start at `start` (default: the first point),
 * then always go to the nearest stop not yet visited. Not always the shortest possible
 * order, but close for the handful of stops a hunt has, and the same every time.
 * Returns indexes into `points`.
 */
export function nearestOrder(points: LatLng[], start = 0): number[] {
  if (!points.length) return [];
  const left = new Set(points.keys());
  const order: number[] = [];
  let at = Math.min(Math.max(start, 0), points.length - 1);
  while (left.size) {
    order.push(at);
    left.delete(at);
    let next = -1;
    let best = Infinity;
    for (const i of left) {
      const d = haversineMetres(points[at]!, points[i]!);
      if (d < best) {
        best = d;
        next = i;
      }
    }
    if (next < 0) break;
    at = next;
  }
  return order;
}

export type HuntBounds = { minLat: number; maxLat: number; minLng: number; maxLng: number };

/** The box around a hunt's stops and path (for "hunts in view" and fitting the map). */
export function huntBounds(stops: LatLng[], sections: HuntSection[] = []): HuntBounds | null {
  const points = [...stops, ...sections.flat().map(toPoint)];
  if (!points.length) return null;
  const b = { minLat: 90, maxLat: -90, minLng: 180, maxLng: -180 };
  for (const p of points) {
    b.minLat = Math.min(b.minLat, p.lat);
    b.maxLat = Math.max(b.maxLat, p.lat);
    b.minLng = Math.min(b.minLng, p.lng);
    b.maxLng = Math.max(b.maxLng, p.lng);
  }
  return b;
}

/** How far before spot 1 a hunt made from taps starts, at most. */
export const HUNT_START_MAX_METRES = 150;
/** Where a lone spot's hunt starts: this far south of it. */
const LONE_START_METRES = 40;
const METRES_PER_DEGREE = 111_320;

/**
 * Where fans begin a hunt whose spots were tapped (the brand taps only the spots): a short walk
 * before spot 1, on the side away from spot 2 (a quarter of the way between them, mirrored, at
 * most `HUNT_START_MAX_METRES`). The brand can drag it in the hunt maker.
 */
export function autoHuntStart(spots: LatLng[]): LatLng {
  const a = spots[0]!;
  const b = spots[1];
  const cos = Math.cos((a.lat * Math.PI) / 180) || 1;
  // Away from spot 2, in metres east and north.
  const dx = b ? (a.lng - b.lng) * cos * METRES_PER_DEGREE : 0;
  const dy = b ? (a.lat - b.lat) * METRES_PER_DEGREE : 0;
  const apart = Math.hypot(dx, dy);
  if (apart < 1) return { lat: a.lat - LONE_START_METRES / METRES_PER_DEGREE, lng: a.lng };
  const metres = Math.min(apart / 4, HUNT_START_MAX_METRES);
  return {
    lat: a.lat + ((dy / apart) * metres) / METRES_PER_DEGREE,
    lng: a.lng + ((dx / apart) * metres) / (METRES_PER_DEGREE * cos),
  };
}
