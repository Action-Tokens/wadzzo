/** A flat surface the phone found, as `ViroARScene` reports it (scene metres). */
export type Surface = {
  anchorId: string;
  type?: string;
  position: readonly number[];
  /** From `position`. */
  center?: readonly number[];
  width?: number;
  height?: number;
  alignment?: string;
};

/** A floor is at least this far under the phone: nearer is a table, or a lap. */
const UNDER_PHONE_M = 0.7;

/**
 * How high the ground is, or null while it isn't known: the lowest surface facing up that is large
 * enough to be ground (a table is higher up, a stray scrap much smaller). As the web's
 * `lib/ar/viro/ground.ts`, for a phone `eye` metres up.
 */
export function groundHeight(surfaces: Iterable<Surface>, eye: number): number | null {
  const up = [...surfaces]
    .filter((s) => s.alignment === "Horizontal" || s.alignment === "HorizontalUpward")
    .map((s) => ({ y: (s.position[1] ?? 0) + (s.center?.[1] ?? 0), size: (s.width ?? 0) * (s.height ?? 0) }))
    .filter((s) => s.y <= eye - UNDER_PHONE_M);
  const widest = Math.max(0, ...up.map((s) => s.size));
  const wide = up.filter((s) => s.size >= widest * 0.3);
  return wide.length ? Math.min(...wide.map((s) => s.y)) : null;
}
