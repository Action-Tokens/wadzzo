import { AR_VISIBLE_RADIUS, distanceMeters } from "./geo";
import type { ArPin, Coords } from "./types";

/** A pin is let go only this far past the edge, so unsteady GPS doesn't make it come and go. */
const LET_GO_M = 20;

/**
 * The pins in the AR scene as one walks: those there stay until well out of range, and ones that
 * come into range (`near`, nearest first) join while there is room; a hunt's piece always does.
 * Gives back `shown` itself when nothing changes.
 */
export function pinsWalking(
  shown: string[],
  { pool, near, pieces, fix, most }: { pool: ArPin[]; near: ArPin[]; pieces: ReadonlyMap<string, unknown>; fix: Coords; most: number },
): string[] {
  const gone = new Set(pool.filter((p) => distanceMeters(fix, p) > AR_VISIBLE_RADIUS + LET_GO_M).map((p) => p.id));
  const next = shown.filter((id) => !gone.has(id));
  const there = new Set(next);
  const open = new Set(pool.map((p) => p.id));
  let room = most - next.filter((id) => open.has(id)).length;
  for (const p of near) {
    if (there.has(p.id) || (room <= 0 && !pieces.has(p.id))) continue;
    next.push(p.id);
    room--;
  }
  return next.length === shown.length && next.every((id, i) => id === shown[i]) ? shown : next;
}
