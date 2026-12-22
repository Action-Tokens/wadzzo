/**
 * A hunt's treasure map (docs/hunts): the lines between its spots, and where everything goes on
 * the paper picture. Pure functions, so the brand's map maker, the fan's progress drawing and the
 * server agree. The brand places points on a live map; the picture itself is our own drawing.
 */

import type { HuntSection } from "./hunt-geometry";
import type { LatLng } from "./map-geometry";

export const DRAWING_KINDS = ["tree", "house", "hills", "water", "ship", "puzzle"] as const;
export type DrawingKind = (typeof DRAWING_KINDS)[number];

/** A small drawing the brand put on the map. */
export type HuntDrawing = { kind: DrawingKind; at: LatLng };

/** How far a line's middle is pulled from straight, in degrees: [lng, lat]. */
export type HuntBend = [number, number];

/** What the picture shows. */
export type HuntPicture = {
  title: string;
  start: LatLng;
  spots: LatLng[];
  /** Line i runs to spot i from the one before it (line 0: from the start). */
  bends: HuntBend[];
  drawings: HuntDrawing[];
};

/** The saved picture's size in pixels. Layouts are fractions of it. */
export const PAPER_WIDTH = 1062;
export const PAPER_HEIGHT = 1800;

/** Where the map may be drawn on the paper (fractions): clear of the title, compass and edges. */
const FRAME = { x: 48 / 354, y: 154 / 600, w: 258 / 354, h: 316 / 600 };
/** A hunt smaller than this (metres) isn't blown up any further. */
const MIN_SPAN_M = 60;
const LINE_STEPS = 16;
const METRES_PER_DEGREE = 111_320;

/** The line to each spot as [lng, lat] points, bent the way the brand pulled it. */
export function huntSections(start: LatLng, spots: LatLng[], bends: HuntBend[]): HuntSection[] {
  const points = [start, ...spots];
  return spots.map((to, i) => {
    const from = points[i]!;
    const [bx, by] = bends[i] ?? [0, 0];
    if (!bx && !by)
      return [
        [from.lng, from.lat],
        [to.lng, to.lat],
      ];
    // A curve whose middle is the midpoint plus the bend.
    const cx = (from.lng + to.lng) / 2 + 2 * bx;
    const cy = (from.lat + to.lat) / 2 + 2 * by;
    return Array.from({ length: LINE_STEPS + 1 }, (_, k): [number, number] => {
      if (k === 0) return [from.lng, from.lat];
      if (k === LINE_STEPS) return [to.lng, to.lat];
      const t = k / LINE_STEPS;
      const u = 1 - t;
      return [
        u * u * from.lng + 2 * u * t * cx + t * t * to.lng,
        u * u * from.lat + 2 * u * t * cy + t * t * to.lat,
      ];
    });
  });
}

export type PaperPoint = [number, number];
export type PaperLayout = {
  start: PaperPoint;
  spots: PaperPoint[];
  /** The line to each spot. */
  lines: PaperPoint[][];
  drawings: { kind: DrawingKind; at: PaperPoint }[];
};

/** Where everything goes on the paper, as fractions (0 to 1) of its width and height. To scale. */
export function paperLayout(p: HuntPicture): PaperLayout {
  // Metres east and south of the start; longitudes are measured the short way round.
  const k = Math.max(Math.cos((p.start.lat * Math.PI) / 180), 0.01);
  const metres = (at: LatLng): PaperPoint => [
    (((at.lng - p.start.lng + 540) % 360) - 180) * METRES_PER_DEGREE * k,
    (p.start.lat - at.lat) * METRES_PER_DEGREE,
  ];
  // Bends are drawn from the nearest copy of each point, so a line never wraps round the world.
  const near = (at: LatLng): LatLng => ({
    lat: at.lat,
    lng: p.start.lng + ((at.lng - p.start.lng + 540) % 360) - 180,
  });
  const lines = huntSections(p.start, p.spots.map(near), p.bends).map((line) =>
    line.map(([lng, lat]) => metres({ lat, lng })),
  );
  const drawings = p.drawings.map((d) => ({ kind: d.kind, at: metres(d.at) }));
  const all = [
    metres(p.start),
    ...p.spots.map(metres),
    ...lines.flat(),
    ...drawings.map((d) => d.at),
  ];
  const xs = all.map((a) => a[0]);
  const ys = all.map((a) => a[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(
    (FRAME.w * PAPER_WIDTH) / Math.max(MIN_SPAN_M, x1 - x0),
    (FRAME.h * PAPER_HEIGHT) / Math.max(MIN_SPAN_M, y1 - y0),
  );
  const put = ([x, y]: PaperPoint): PaperPoint => [
    FRAME.x + FRAME.w / 2 + ((x - (x0 + x1) / 2) * scale) / PAPER_WIDTH,
    FRAME.y + FRAME.h / 2 + ((y - (y0 + y1) / 2) * scale) / PAPER_HEIGHT,
  ];
  return {
    start: put(metres(p.start)),
    spots: p.spots.map((s) => put(metres(s))),
    lines: lines.map((line) => line.map(put)),
    drawings: drawings.map((d) => ({ kind: d.kind, at: put(d.at) })),
  };
}

/**
 * A short key for what the picture shows. Saved with the picture, so a hunt whose spots, lines,
 * drawings or name changed afterwards is known to need a new one. Coordinates count to about
 * 10 cm. Not for security.
 */
export function pictureKey(p: HuntPicture): string {
  const n = (v: number) => (Math.round(v * 1e6) / 1e6 || 0).toFixed(6);
  const at = (a: LatLng) => `${n(a.lat)},${n(a.lng)}`;
  const text = [
    p.title,
    at(p.start),
    p.spots.map(at).join(" "),
    p.spots.map((_, i) => (p.bends[i] ?? [0, 0]).map(n).join(",")).join(" "),
    p.drawings.map((d) => `${d.kind}@${at(d.at)}`).join(" "),
  ].join("|");
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2_654_435_761);
    b = Math.imul(b ^ c, 1_597_334_677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** Minutes a hunt takes: the way there, plus a few at each spot to look around and collect. */
export const MINUTES_PER_SPOT = 3;
