/**
 * ── Coin mesh ──────────────────────────────────────────────────────────────
 *
 * Built procedurally for `ViroGeometry` as two meshes, the second drawn over the first: the solid
 * `body` (element 0 = the backing discs, element 1 = the rim in the rarity colour), and the `faces`,
 * UV-mapped to the pin's image (centre-cropped square, like the web's coin face). Without the
 * backing, a picture with a clear background, like most logos, leaves a hole you look through.
 * Sizes mirror the web's `ArPinObject3D`: radius 1.35 m, 0.26 m thick.
 */

export const PIN_RADIUS_M = 1.35;
export const PIN_THICKNESS_M = 0.26;
/** How far the backing sits under the art: any closer and the two flicker on far pins. */
const BACKING_GAP_M = 0.03;
/**
 * How high a coin's middle is, metres: its foot just clears the ground. Lower, it was drawn below
 * the ground, and the eye read that as standing much nearer than it does.
 */
export const PIN_FLOAT_HEIGHT_M = 1.65;

type V3 = [number, number, number];
type V2 = [number, number];

export type CoinMesh = {
  vertices: V3[];
  normals: V3[];
  texcoords: V2[];
  triangleIndices: number[][];
};

/** The two round faces, `h` in front of and behind the middle. */
function buildFaces(segments: number, radius: number, h: number): CoinMesh {
  const vertices: V3[] = [];
  const normals: V3[] = [];
  const texcoords: V2[] = [];
  const faces: number[] = [];

  // Faces: a centre vertex + ring, front (+Z) and back (−Z).
  for (const side of [1, -1] as const) {
    const centre = vertices.length;
    vertices.push([0, 0, side * h]);
    normals.push([0, 0, side]);
    texcoords.push([0.5, 0.5]);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const y = Math.sin(a) * radius;
      vertices.push([x, y, side * h]);
      normals.push([0, 0, side]);
      // Back face mirrors U so the art reads the right way round from behind.
      texcoords.push([0.5 + (side === 1 ? 1 : -1) * (x / radius) * 0.5, 0.5 - (y / radius) * 0.5]);
    }
    for (let i = 0; i < segments; i++) {
      const a = centre + 1 + i;
      const b = centre + 2 + i;
      if (side === 1) faces.push(centre, a, b);
      else faces.push(centre, b, a);
    }
  }

  return { vertices, normals, texcoords, triangleIndices: [faces] };
}

export function buildCoin(segments = 48, radius = PIN_RADIUS_M, thickness = PIN_THICKNESS_M): { body: CoinMesh; faces: CoinMesh } {
  const h = thickness / 2;
  const body = buildFaces(segments, radius, h - BACKING_GAP_M);
  const { vertices, normals, texcoords } = body;
  const rim: number[] = [];

  // Rim: a band of quads with outward normals.
  const rimStart = vertices.length;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    vertices.push([nx * radius, ny * radius, h], [nx * radius, ny * radius, -h]);
    normals.push([nx, ny, 0], [nx, ny, 0]);
    texcoords.push([i / segments, 0], [i / segments, 1]);
  }
  for (let i = 0; i < segments; i++) {
    const f0 = rimStart + i * 2;
    const b0 = f0 + 1;
    const f1 = f0 + 2;
    const b1 = f0 + 3;
    rim.push(f0, b0, f1, f1, b0, b1);
  }

  body.triangleIndices.push(rim);
  return { body, faces: buildFaces(segments, radius, h) };
}
