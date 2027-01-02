import { PUZZLE_HEIGHT, PUZZLE_WIDTH, type PuzzlePiece } from "~/lib/hunts/puzzle";

type V2 = [number, number];
type V3 = [number, number, number];

export type PieceMesh = {
  /** The face's outline for `ViroPolygon`, in metres: y up, the cell's middle at the origin. */
  outline: V2[];
  /** Which part of the whole puzzle's picture it is: left, top, right, bottom (0 to 1). */
  part: [number, number, number, number];
  /** Where the front and back faces sit on z. */
  front: number;
  back: number;
  /** The band round the edge, for `ViroGeometry` (one element, drawn in the edge colour). */
  side: { vertices: V3[]; normals: V3[]; texcoords: V2[]; triangleIndices: number[] };
};

/**
 * A hunt's next spot in the camera view (docs/hunts): its puzzle piece as a flat slab, port of the
 * web's `createPieceMesh` (apps/ar/src/lib/ar/webgl/puzzlePiece.ts). The two faces are
 * `ViroPolygon`s (Viro fills a concave outline itself) carrying its part of the cover; the band round
 * the edge is built here, one quad per edge of the outline. `size` is the longest side.
 */
export function buildPiece(cut: Pick<PuzzlePiece, "outline" | "centre" | "box">, size: number, depth: number): PieceMesh {
  const [cx, cy] = cut.centre;
  const scale = size / Math.max(cut.box.w, cut.box.h);
  // The cut is drawn with y going down; the world's goes up.
  const outline = cut.outline.map(([x, y]): V2 => [(x - cx) * scale, (cy - y) * scale]);
  const n = outline.length;
  // Which way the outline runs decides which side of each edge is out.
  const area = outline.reduce((sum, [x0, y0], i) => {
    const [x1, y1] = outline[(i + 1) % n]!;
    return sum + x0 * y1 - x1 * y0;
  }, 0);
  const out = area < 0 ? 1 : -1;
  const front = depth / 2;
  const back = -depth / 2;

  const vertices: V3[] = [];
  const normals: V3[] = [];
  const texcoords: V2[] = [];
  const triangleIndices: number[] = [];
  outline.forEach(([x0, y0], i) => {
    const [x1, y1] = outline[(i + 1) % n]!;
    const length = Math.hypot(x1 - x0, y1 - y0) || 1;
    const normal: V3 = [(-(y1 - y0) / length) * out, ((x1 - x0) / length) * out, 0];
    const k = vertices.length;
    vertices.push([x0, y0, front], [x0, y0, back], [x1, y1, front], [x1, y1, back]);
    normals.push(normal, normal, normal, normal);
    texcoords.push([i / n, 0], [i / n, 1], [(i + 1) / n, 0], [(i + 1) / n, 1]);
    triangleIndices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  });
  const { x, y, w, h } = cut.box;
  const part: PieceMesh["part"] = [x / PUZZLE_WIDTH, y / PUZZLE_HEIGHT, (x + w) / PUZZLE_WIDTH, (y + h) / PUZZLE_HEIGHT];
  return { outline, part, front, back, side: { vertices, normals, texcoords, triangleIndices } };
}
