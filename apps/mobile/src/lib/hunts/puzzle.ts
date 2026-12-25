// Copied verbatim from packages/geo/src/puzzle.ts (the app is not in the pnpm workspace) — keep in sync.
/**
 * Cuts a picture into a jigsaw with any number of pieces (docs/hunts): one per spot of a hunt.
 *
 * Pieces sit in rows that hold the same number of pieces, or one apart (7 = 3 + 4), whichever
 * rows make them closest to square. Every edge between two pieces is made once and used by both,
 * so they always meet. Pure numbers (no canvas): the brand portal, the fan app's puzzle and the
 * 3D piece in AR all draw the same outlines.
 */

export const PUZZLE_WIDTH = 400;
/** Covers are cropped to 4:3. */
export const PUZZLE_HEIGHT = 300;

type Point = [number, number];

export type PuzzlePiece = {
  /** 0-based: piece 0 belongs to spot 1. */
  index: number;
  /** Its edge, clockwise, as points on the 400 x 300 picture (the last joins the first). */
  outline: Point[];
  /** The box around it, tabs included. */
  box: { x: number; y: number; w: number; h: number };
  /** The middle of its cell (tabs left out): where a number or badge goes. */
  centre: Point;
  /** The smaller side of its cell. */
  size: number;
};

export type Puzzle = { rows: number[]; pieces: PuzzlePiece[] };

/** Points per curve of a tab. */
const CURVE_STEPS = 8;

/** The same numbers every time for the same seed, so a hunt's puzzle never changes shape. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Pieces per row for `n` pieces: the split whose pieces are closest to square. */
function rowsFor(n: number): number[] {
  let best = { score: Infinity, rows: [n] };
  for (let r = 1; r <= n; r++) {
    const rows = Array.from(
      { length: r },
      (_, i) => Math.floor(((i + 1) * n) / r) - Math.floor((i * n) / r),
    );
    const score =
      rows.reduce(
        (sum, k) => sum + k * Math.abs(Math.log(PUZZLE_WIDTH / k / (PUZZLE_HEIGHT / r))),
        0,
      ) / n;
    if (score < best.score - 1e-6) best = { score, rows };
  }
  return best.rows;
}

const curve = (a: Point, b: Point, c: Point, d: Point): Point[] =>
  Array.from({ length: CURVE_STEPS }, (_, i) => {
    const t = (i + 1) / CURVE_STEPS;
    const u = 1 - t;
    const at = (k: 0 | 1) =>
      u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return [at(0), at(1)];
  });

export function cutPuzzle(count: number): Puzzle {
  const n = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1;
  const rows = rowsFor(n);
  const h = PUZZLE_HEIGHT / rows.length;
  const small = Math.min(h, PUZZLE_WIDTH / Math.max(...rows));
  const random = seeded(n * 77 + 5);

  /** One edge from `a` to `b`: a tab bulging to a random side, or straight if there's no room. */
  const edge = (a: Point, b: Point): Point[] => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tab = Math.min(small * 0.34, length * 0.5);
    if (tab < small * 0.13) return [a, b];
    const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const side = random() < 0.5 ? 1 : -1;
    const middle = length * (0.46 + random() * 0.08);
    // u along the edge from the tab's middle, v out from it, both in tab sizes.
    const p = (u: number, v: number): Point => [
      a[0] + ux * (middle + u * tab) - uy * v * tab * side,
      a[1] + uy * (middle + u * tab) + ux * v * tab * side,
    ];
    const neck = p(-0.45, 0);
    return [
      a,
      neck,
      ...curve(neck, p(-0.2, 0), p(-0.2, 0.1), p(-0.28, 0.26)),
      ...curve(p(-0.28, 0.26), p(-0.42, 0.52), p(-0.25, 0.8), p(0, 0.8)),
      ...curve(p(0, 0.8), p(0.25, 0.8), p(0.42, 0.52), p(0.28, 0.26)),
      ...curve(p(0.28, 0.26), p(0.2, 0.1), p(0.2, 0), p(0.45, 0)),
      b,
    ];
  };

  // Where each row's pieces begin and end.
  const xs = rows.map((k) => Array.from({ length: k + 1 }, (_, i) => (i * PUZZLE_WIDTH) / k));

  // Edges between rows. Where the rows above and below don't line up, the edge is split at every
  // corner of either, so each part has one piece on each side.
  const between = xs.slice(1).map((below, j) => {
    const y = (j + 1) * h;
    const corners = [...new Set([...xs[j]!, ...below])].sort((a, b) => a - b);
    const stops = corners.filter((x, i) => i === 0 || x - corners[i - 1]! > 0.5);
    return stops
      .slice(1)
      .map((x, i) => ({ from: stops[i]!, to: x, line: edge([stops[i]!, y], [x, y]) }));
  });

  const pieces: PuzzlePiece[] = [];
  rows.forEach((k, j) => {
    const y0 = j * h;
    const y1 = j === rows.length - 1 ? PUZZLE_HEIGHT : (j + 1) * h;
    const sides = xs[j]!.map((x, i): Point[] =>
      i > 0 && i < k
        ? edge([x, y0], [x, y1])
        : [
            [x, y0],
            [x, y1],
          ],
    );
    for (let i = 0; i < k; i++) {
      const [x0, x1] = [xs[j]![i]!, xs[j]![i + 1]!];
      const along = (row: (typeof between)[number] | undefined, y: number): Point[][] =>
        row
          ? row.filter((e) => e.from > x0 - 0.6 && e.to < x1 + 0.6).map((e) => e.line)
          : [
              [
                [x0, y],
                [x1, y],
              ],
            ];
      const top = along(between[j - 1], y0);
      const bottom = along(between[j], y1)
        .map((line) => [...line].reverse())
        .reverse();
      // Clockwise: top, right, bottom, left. Each line starts where the last ended.
      const outline = [...top, sides[i + 1]!, ...bottom, [...sides[i]!].reverse()].flatMap((line) =>
        line.slice(0, -1),
      );
      const px = outline.map((p) => p[0]);
      const py = outline.map((p) => p[1]);
      const box = { x: Math.min(...px), y: Math.min(...py), w: 0, h: 0 };
      box.w = Math.max(...px) - box.x;
      box.h = Math.max(...py) - box.y;
      pieces.push({
        index: pieces.length,
        outline,
        box,
        centre: [(x0 + x1) / 2, (y0 + y1) / 2],
        size: Math.min(x1 - x0, y1 - y0),
      });
    }
  });
  return { rows, pieces };
}

/** A piece's outline as an SVG / `Path2D` path. */
export const piecePath = ({ outline }: Pick<PuzzlePiece, "outline">) =>
  `M${outline.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}Z`;
