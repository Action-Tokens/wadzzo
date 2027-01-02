import { bearingDegrees, distanceMeters, offsetBy } from "@wadzzo/ar-core/ar/geo";
import type { Coords, GeoFix } from "@wadzzo/ar-core/ar/types";

/** GPS readings wander this far, in metres, around a phone that lies still. */
const WANDERS_M = { least: 4, most: 12 };
/** Walking, as the phone itself tells it (m/s), and how far the view may then trail behind. */
const WALKS_MPS = 0.7;
const TRAILS_M = 1.5;
/** Seconds the view takes to make up most of the way to where the fan is. */
const GLIDE_S = 0.5;
/** Further than this isn't a walk but a first reading put right: nothing to glide through. */
const JUMPS_M = 60;

/**
 * Where the fan stands, by the latest reading. Each reading is a few metres off in its own way, and
 * pins drawn from it straight away jump about a phone held still. So one within that error moves
 * nothing, and one beyond it only takes the fan along as far as it is beyond.
 */
export function standing(was: Coords | null, fix: GeoFix): Coords {
  const here = { lat: fix.lat, lng: fix.lng };
  if (!was) return here;
  const off = distanceMeters(was, fix);
  const slack =
    (fix.speed ?? 0) > WALKS_MPS
      ? TRAILS_M
      : Math.min(WANDERS_M.most, Math.max(WANDERS_M.least, fix.accuracy));
  if (off <= slack) return was;
  return offsetBy(was, off - slack, bearingDegrees(was, fix));
}

/** Moves `at` towards `goal` (metres in the scene) for a frame of `dt` seconds. */
export function glide(at: { x: number; z: number }, goal: { x: number; z: number }, dt: number) {
  const dx = goal.x - at.x;
  const dz = goal.z - at.z;
  const share = Math.hypot(dx, dz) > JUMPS_M ? 1 : 1 - Math.exp(-dt / GLIDE_S);
  at.x += dx * share;
  at.z += dz * share;
}
