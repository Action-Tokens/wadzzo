/**
 * Shapes ReactVision has no component for, as `ViroGeometry` takes them. Plain numbers, one material
 * to a mesh (copied from apps/ar/src/lib/ar/viro/meshes.ts: keep in sync). Pictures are laid on from the top, as the engine reads them.
 */
type V3 = [number, number, number];
type V2 = [number, number];
/** `triangleIndices` holds one flat list per element: what the native side takes. */
export type Mesh = { vertices: V3[]; normals: V3[]; texcoords: V2[]; triangleIndices: number[][] };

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
  const triangles: V3[] = [];
  for (let j = 0; j <= up; j++)
    for (let i = 0; i <= across; i++) {
      mesh.vertices.push(at(i / across, j / up));
      mesh.texcoords.push([i / across, 1 - j / up]);
    }
  const row = across + 1;
  for (let j = 0; j < up; j++)
    for (let i = 0; i < across; i++) {
      const a = j * row + i;
      triangles.push([a, a + 1, a + row], [a + 1, a + row + 1, a + row]);
    }
  const sum: V3[] = mesh.vertices.map(() => [0, 0, 0]);
  for (const [a, b, c] of triangles) {
    const [p, q, r] = [mesh.vertices[a]!, mesh.vertices[b]!, mesh.vertices[c]!];
    const n = cross(minus(q, p), minus(r, p));
    for (const k of [a, b, c]) for (let d = 0; d < 3; d++) sum[k]![d]! += n[d]!;
  }
  mesh.normals = sum.map(unit);
  mesh.triangleIndices = [triangles.flat()];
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
