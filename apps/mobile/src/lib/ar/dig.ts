/**
 * ── Digging up a hunt's piece (docs/hunts) ─────────────────────────────────
 *
 * The fan slides a thumb up and down on the camera view; each push down is a stroke of the shovel,
 * and after `DIG_STROKES` of them the piece is out. It can't fail and has no timer. Pure functions,
 * the same on the web and in the phone app (`apps/mobile/src/lib/ar/dig.ts` is a copy).
 */

/** Strokes until the piece is out. */
export const DIG_STROKES = 5;
/** How far down one stroke goes, in screen pixels. */
export const STROKE_PX = 22;
/** How far back up before the next one counts. */
const LIFT_PX = 12;
/** Held still on the shovel, it digs by itself this often, ms. */
export const HOLD_STROKE_MS = 450;

/** A thumb on the screen: `edge` is its highest point while pushing, its lowest while lifting. */
export type DigHand = { edge: number; lifting: boolean };

export const startHand = (y: number): DigHand => ({ edge: y, lifting: false });

/** The thumb moved to `y` (down is more): the hand after it, and whether that finished a stroke. */
export function moveHand(hand: DigHand, y: number): { hand: DigHand; stroke: boolean } {
  if (hand.lifting) {
    const edge = Math.max(hand.edge, y);
    return edge - y >= LIFT_PX
      ? { hand: { edge: y, lifting: false }, stroke: false }
      : { hand: { edge, lifting: true }, stroke: false };
  }
  const edge = Math.min(hand.edge, y);
  return y - edge >= STROKE_PX
    ? { hand: { edge: y, lifting: true }, stroke: true }
    : { hand: { edge, lifting: false }, stroke: false };
}

/** How far a thumb slides to take the shovel from the ground to its highest, in screen pixels. */
const REACH_PX = 46;

/**
 * How high the shovel is, 0 (in the ground) to 1, for a thumb at `y`. `ground` is where the thumb
 * had it in the ground, and moves along when the thumb goes further than the shovel can.
 */
export function shovelLift(ground: number, y: number): { ground: number; lift: number } {
  const at = Math.min(Math.max(ground, y), y + REACH_PX);
  return { ground: at, lift: (at - y) / REACH_PX };
}

/** How deep a hole of this many strokes is, 0 to 1. At 1 the piece is out. */
export const digDepth = (strokes: number) => Math.min(1, Math.max(0, strokes / DIG_STROKES));
