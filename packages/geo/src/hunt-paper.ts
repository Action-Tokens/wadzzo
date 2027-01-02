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

/** How long a line is, in metres (flat-earth; fine for a walk). */
function lineMetres(line: HuntSection): number {
  let m = 0;
  for (let k = 1; k < line.length; k++) {
    const [x0, y0] = line[k - 1]!;
    const [x1, y1] = line[k]!;
    const cos = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
    m += Math.hypot((x1 - x0) * cos, y1 - y0) * METRES_PER_DEGREE;
  }
  return m;
}

/** One hunt title on the map: where, how long its line is (`huntLabelSize`), and its direction. */
export type HuntLabel = {
  at: LatLng;
  metres: number;
  /** The line's direction on a north-up map, in degrees clockwise from east (−90 is up). */
  angle: number;
};

/**
 * Where a hunt's title goes on a map: in the middle of every line between two spots, along it.
 * Never on the line "to spot 1": spot 1 is the start (an older hunt's separate start line gets no
 * name). A one-spot hunt has its title on its spot.
 */
export function huntLabels(sections: HuntSection[], spots: LatLng[]): HuntLabel[] {
  const labels: HuntLabel[] = [];
  for (const line of sections.slice(1)) {
    const metres = lineMetres(line);
    if (metres <= 0) continue;
    // A bent line's middle is its middle point; a straight one has two ends to average.
    const m = (line.length - 1) / 2;
    const a = line[Math.floor(m)]!;
    const b = line[Math.ceil(m)]!;
    const at = { lat: (a[1] + b[1]) / 2, lng: (a[0] + b[0]) / 2 };
    // Its direction there: across the middle (on the map, north is up, so latitude grows upward).
    const from = line[Math.max(0, Math.ceil(m) - 1)]!;
    const to = line[Math.min(line.length - 1, Math.floor(m) + 1)]!;
    const cos = Math.cos((at.lat * Math.PI) / 180) || 1;
    const angle = (Math.atan2(-(to[1] - from[1]) / cos, to[0] - from[0]) * 180) / Math.PI;
    labels.push({ at, metres, angle });
  }
  if (!labels.length && spots[0]) labels.push({ at: { lat: spots[0].lat, lng: spots[0].lng }, metres: 0, angle: 0 });
  return labels;
}

/**
 * How far to turn a title (degrees, clockwise) so it runs along its line on a map turned to
 * `bearing`, and never reads upside down: always within half a turn, −90° to 90°.
 */
export function uprightAngle(angle: number, bearing: number): number {
  let a = (((angle - bearing) % 360) + 540) % 360 - 180;
  if (a > 90) a -= 180;
  if (a < -90) a += 180;
  return a === -0 ? 0 : a;
}

/** A puzzle piece at each end of the line covers this much of it on screen (px). */
const LABEL_ENDS_PX = 52;
const LABEL_MAX_PX = 170;
const LABEL_MIN_PX = 56;
const LABEL_FONT = { max: 11, min: 8 };

/**
 * How big a hunt's title is drawn so it fits its line at this zoom: the line's length on screen
 * less the pieces at its ends. A short line gets smaller text (down to 8 px); past that the label
 * keeps a small width and the title is cut with an ellipsis.
 */
export function huntLabelSize(
  metres: number,
  lat: number,
  zoom: number,
  title: string,
): { fontSize: number; maxWidth: number } {
  // Mapbox's 512 px tiles: metres per screen pixel at this zoom and latitude.
  const perPx = (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
  const room = metres / perPx - LABEL_ENDS_PX;
  // About 0.6 em a letter in the HUD font, plus the label's padding and border.
  const fits = (room - 24) / (Math.max(title.length, 1) * 0.6);
  const fontSize = Math.round(Math.min(LABEL_FONT.max, Math.max(LABEL_FONT.min, fits)) * 2) / 2;
  const maxWidth = Math.round(Math.min(LABEL_MAX_PX, Math.max(LABEL_MIN_PX, room)));
  return { fontSize, maxWidth };
}

export type PaperPoint = [number, number];
export type PaperLayout = {
  start: PaperPoint;
  spots: PaperPoint[];
  /** The line to each spot. */
  lines: PaperPoint[][];
  drawings: { kind: DrawingKind; at: PaperPoint }[];
  /** Where any other place is on this paper, such as the fan. Can fall outside it. */
  place: (at: LatLng) => PaperPoint;
  /** How much of the paper's width one metre is. */
  perMetre: number;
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
    place: (at) => put(metres(at)),
    perMetre: scale / PAPER_WIDTH,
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
