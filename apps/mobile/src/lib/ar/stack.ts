/**
 * ── Pins behind each other ─────────────────────────────────────────────────
 *
 * In AR every pin stands at its real place, so pins dropped close together cover one another. This
 * says which ones are under the crosshair, nearest first, so a fan can step from the one in front to
 * the ones behind it. Kept the same as the web's `packages/ar-core/src/ar/stack.ts`, which has the tests.
 */

export type StackTarget = { id: string; position: readonly number[]; radius: number };
export type StackPose = { position: readonly number[]; forward: readonly number[] };
/** `off`: how far off its middle the aim is, 1 at its edge. `hit`: on the pin itself, not just near. */
export type Under = { id: string; range: number; off: number; hit: boolean };

/** A far pin is tiny: aiming this near it (degrees) counts. */
const NEAR_ENOUGH_DEG = 2.5;
/** Pins this close to each other are drawn over one another. */
const SAME_SPOT_M = 1.5;
const DEG = 180 / Math.PI;

/** The pins under the crosshair, nearest first. */
export function pinsUnder(pose: StackPose, targets: readonly StackTarget[]): Under[] {
  const [px = 0, py = 0, pz = 0] = pose.position;
  const [fx = 0, fy = 0, fz = 0] = pose.forward;
  return targets
    .map((t) => {
      const [dx, dy, dz] = [
        (t.position[0] ?? 0) - px,
        (t.position[1] ?? 0) - py,
        (t.position[2] ?? 0) - pz,
      ];
      const range = Math.hypot(dx, dy, dz) || 0.01;
      const dot = (dx * fx + dy * fy + dz * fz) / (range * (Math.hypot(fx, fy, fz) || 1));
      const angle = Math.acos(Math.max(-1, Math.min(1, dot))) * DEG;
      const half = Math.atan(t.radius / range) * DEG;
      return {
        id: t.id,
        range,
        off: angle / Math.max(half, NEAR_ENOUGH_DEG),
        hit: angle <= half,
      };
    })
    .filter((u) => u.off <= 1)
    .sort((a, b) => a.range - b.range || (a.id < b.id ? -1 : 1))
    .map(({ id, range, off, hit }) => ({ id, range, off, hit }));
}

/** The one aimed at: `chosen` while it's under the crosshair, else the front one, else the closest. */
export function aimedOf(under: readonly Under[], chosen?: string | null): string | null {
  const one =
    under.find((u) => u.id === chosen) ??
    under.find((u) => u.hit) ??
    [...under].sort((a, b) => a.off - b.off)[0];
  return one?.id ?? null;
}

/**
 * The next pin to step to: the nearest one not in `seen` yet, so each comes once even as pins at the
 * same distance swap places. After the last one, the front one again (and `seen` starts over).
 */
export function nextBehind(under: readonly Under[], seen: Set<string>): string | null {
  const next = under.find((u) => !seen.has(u.id));
  if (!next) seen.clear();
  const id = (next ?? under[0])?.id ?? null;
  if (id) seen.add(id);
  return id;
}

/** "2 of 5 here": how many of the pins under the crosshair have been seen, with the open one. */
export function stackCount(under: readonly Under[], open: string | null, seen: Set<string>) {
  if (!under.some((u) => u.id === open)) return { at: 0, of: 0 };
  return { at: under.filter((u) => seen.has(u.id) || u.id === open).length, of: under.length };
}

/** Pins to leave out of the picture while `chosen` is shown: in front of it, or on the same spot. */
export function hidingIt(under: readonly Under[], chosen: string): string[] {
  const at = under.find((u) => u.id === chosen);
  if (!at) return [];
  return under.filter((u) => u.id !== chosen && u.range <= at.range + SAME_SPOT_M).map((u) => u.id);
}
