import { PIN_RADIUS_M, PIN_THICKNESS_M } from "../webgl/ArPinObject3D";
import { pieceGeometry } from "../webgl/puzzlePiece";

/**
 * Shapes ReactVision has no component for, as `ViroGeometry` takes them. Plain numbers, one material
 * to a mesh. Pictures are laid on from the top, as the engine reads them.
 */
type V3 = [number, number, number];
type V2 = [number, number];
export type Mesh = { vertices: V3[]; normals: V3[]; texcoords: V2[]; triangleIndices: V3[] };

const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** A sheet of `across` by `up` squares, bent by `at` (both 0 to 1), with its normals worked out. */
function sheet(across: number, up: number, at: (u: number, v: number) => V3): Mesh {
  const mesh: Mesh = { vertices: [], normals: [], texcoords: [], triangleIndices: [] };
  for (let j = 0; j <= up; j++)
    for (let i = 0; i <= across; i++) {
      mesh.vertices.push(at(i / across, j / up));
      mesh.texcoords.push([i / across, 1 - j / up]);
    }
  const row = across + 1;
  for (let j = 0; j < up; j++)
    for (let i = 0; i < across; i++) {
      const a = j * row + i;
      mesh.triangleIndices.push([a, a + 1, a + row], [a + 1, a + row + 1, a + row]);
    }
  const sum: V3[] = mesh.vertices.map(() => [0, 0, 0]);
  for (const [a, b, c] of mesh.triangleIndices) {
    const [p, q, r] = [mesh.vertices[a]!, mesh.vertices[b]!, mesh.vertices[c]!];
    const n = cross(minus(q, p), minus(r, p));
    for (const k of [a, b, c]) for (let d = 0; d < 3; d++) sum[k]![d]! += n[d]!;
  }
  mesh.normals = sum.map(unit);
  return mesh;
}

/** A round rod standing on `from`, `r0` thick at the foot and `r1` at the top. */
export const rod = (r0: number, r1: number, from: number, to: number, sides = 14) =>
  sheet(sides, 1, (u, v) => {
    const turn = -u * Math.PI * 2;
    const r = r0 + (r1 - r0) * v;
    return [Math.cos(turn) * r, from + (to - from) * v, Math.sin(turn) * r];
  });

/** A round bar lying across, `half` to each side of the middle, closed at its ends. */
export const bar = (radius: number, half: number, y: number) =>
  sheet(12, 6, (u, v) => {
    const turn = u * Math.PI * 2;
    const r = v === 0 || v === 1 ? 0 : radius * (v < 0.2 || v > 0.8 ? 0.75 : 1);
    return [(v * 2 - 1) * half, y + Math.cos(turn) * r, Math.sin(turn) * r];
  });

/** One arm of the grip, bending out to `side`. */
export const gripArm = (side: 1 | -1) =>
  sheet(8, 8, (u, v) => {
    const turn = -u * Math.PI * 2;
    const out = side * 0.066 * Math.sin((v * Math.PI) / 2);
    return [out + Math.cos(turn) * 0.012, 0.885 + v * 0.1, Math.sin(turn) * 0.012];
  });

/** The blade: pointed, dished, its tip at the origin. */
export const blade = () =>
  sheet(10, 14, (u, v) => {
    const x = u * 2 - 1;
    const half = 0.115 * Math.min(1, (v / 0.5) ** 0.55) * (1 - 0.1 * v);
    return [x * half, v * 0.33, 0.02 - 0.042 * (1 - x * x) + 0.05 * (1 - v) ** 2];
  });

/** An uneven lump of earth, about 1 in radius. */
export const lump = (seed: number) =>
  sheet(16, 10, (u, v) => {
    const turn = -u * Math.PI * 2;
    const [ring, y] = [Math.sin(v * Math.PI), -Math.cos(v * Math.PI)];
    const [x, z] = [Math.cos(turn) * ring, Math.sin(turn) * ring];
    const r = 1 + 0.16 * Math.sin(x * 7 + y * 11 + z * 5 + seed) + 0.07 * Math.sin(x * 17 - z * 13);
    return [x * r, y * r, z * r];
  });

/** A round face looking along `side` of z, its picture the right way round from there. */
export const disc = (radius: number, side: 1 | -1, z: number): Mesh => {
  const mesh: Mesh = {
    vertices: [[0, 0, z]],
    normals: [[0, 0, side]],
    texcoords: [[0.5, 0.5]],
    triangleIndices: [],
  };
  for (let i = 0; i <= 48; i++) {
    const turn = side * (i / 48) * Math.PI * 2;
    const [x, y] = [Math.cos(turn), Math.sin(turn)];
    mesh.vertices.push([x * radius, y * radius, z]);
    mesh.normals.push([0, 0, side]);
    mesh.texcoords.push([0.5 + (side * x) / 2, 0.5 - y / 2]);
    if (i > 0) mesh.triangleIndices.push([0, i, i + 1]);
  }
  return mesh;
};

/** A hunt's puzzle piece, cut as `createPieceMesh` cuts it: its two faces, and its edge. */
export function pieceMeshes(piece: { count: number; index: number }) {
  const key = `${piece.count}:${piece.index}`;
  const had = pieces.get(key);
  if (had) return had;
  const geometry = pieceGeometry(piece, PIN_RADIUS_M * 2.1, PIN_THICKNESS_M);
  const { position, normal, uv } = geometry.attributes;
  const part = (group: number): Mesh => {
    const mesh: Mesh = { vertices: [], normals: [], texcoords: [], triangleIndices: [] };
    for (const { start, count, materialIndex } of geometry.groups) {
      if (materialIndex !== group) continue;
      for (let i = start; i < start + count; i++) {
        mesh.vertices.push([position!.getX(i), position!.getY(i), position!.getZ(i)]);
        mesh.normals.push([normal!.getX(i), normal!.getY(i), normal!.getZ(i)]);
        mesh.texcoords.push([uv!.getX(i), 1 - uv!.getY(i)]);
      }
    }
    for (let i = 0; i < mesh.vertices.length; i += 3) mesh.triangleIndices.push([i, i + 1, i + 2]);
    return mesh;
  };
  const { min, max } = geometry.boundingBox!;
  const made = {
    face: part(0),
    edge: part(1),
    box: { min: min.toArray(), max: max.toArray() },
    aspect: (max.x - min.x) / (max.y - min.y),
  };
  geometry.dispose();
  pieces.set(key, made);
  return made;
}
const pieces = new Map<
  string,
  { face: Mesh; edge: Mesh; box: { min: V3; max: V3 }; aspect: number }
>();

/** A flat sheet on the ground, `size` metres each way, seen from above. */
export const sheetOf = (size: number) =>
  sheet(1, 1, (u, v) => [(u - 0.5) * size, 0, (0.5 - v) * size]);
