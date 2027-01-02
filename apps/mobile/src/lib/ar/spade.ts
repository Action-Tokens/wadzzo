// Copied from packages/ar-core/src/ar/spade.ts: keep in sync.
import { digDepth } from "./dig";

/**
 * ── The spade's movement (docs/hunts) ──────────────────────────────────────
 *
 * The spade follows the fan's thumb the way one is used: pushed down it goes into the ground, pulled
 * up it is levered back, comes out with a load of earth and throws it aside. Pure numbers, so
 * whatever draws it, on the web or in the phone app, moves it the same.
 */

/** The thumb on the screen: how high it holds the spade (0 to 1), and to which side (-1 to 1). */
export type SpadeHand = { lift: number; lean: number };

export type Spade = {
  strokes: number;
  /** How deep the hole is drawn, easing towards the strokes. */
  depth: number;
  /** How high the spade is and how fast it moves: it has weight, so it lags and settles. */
  lift: number;
  speed: number;
  lean: number;
  /** The turn of the wrist that throws the earth off. */
  swing: number;
  swingSpeed: number;
  /** Earth on the blade. */
  loaded: boolean;
  /** A stroke made without a sliding thumb (held, tapped): the spade does it by itself. */
  kick: number;
};

export const restingSpade = (): Spade => ({
  strokes: 0,
  depth: 0,
  lift: 0,
  speed: 0,
  lean: 0,
  swing: 0,
  swingSpeed: 0,
  loaded: false,
  kick: 0,
});

/** The spade `dt` seconds later. `threw` is true on the step the earth leaves the blade. */
export function moveSpade(
  was: Spade,
  { strokes, hand }: { strokes: number; hand: SpadeHand | null },
  dt: number,
): { spade: Spade; threw: boolean } {
  const s = { ...was, strokes };
  if (strokes > was.strokes) {
    s.loaded = true;
    if (!hand) s.kick = 1;
  }
  s.depth += (digDepth(strokes) - s.depth) * Math.min(1, dt * 7);
  s.kick = Math.max(0, s.kick - dt * 2.4);
  const to = hand?.lift ?? Math.sin(s.kick * Math.PI);
  // Held back by the ground until it is free of it.
  const inGround = s.lift < 0.18 && to > s.lift;
  s.speed += ((to - s.lift) * (inGround ? 260 : 520) - s.speed * 32) * dt;
  s.lift = Math.min(1.08, Math.max(-0.12, s.lift + s.speed * dt));
  s.lean += ((hand?.lean ?? 0) - s.lean) * Math.min(1, dt * 14);
  const threw = s.loaded && s.lift > 0.72;
  if (threw) {
    s.loaded = false;
    s.swingSpeed = 11;
  }
  s.swingSpeed += (-s.swing * 130 - s.swingSpeed * 13) * dt;
  s.swing += s.swingSpeed * dt;
  return { spade: s, threw };
}

/** Whether nothing moves any more, so it needn't be worked out again. */
export const spadeRests = (s: Spade) =>
  Math.abs(s.speed) + Math.abs(s.lift) + Math.abs(s.swing) + Math.abs(s.swingSpeed) < 0.002 &&
  s.kick === 0 &&
  Math.abs(digDepth(s.strokes) - s.depth) < 0.002;

const smooth = (x: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Where it stands and how it is turned (degrees), for a spade one metre tall with its tip at 0. */
export function spadePose(s: Spade): {
  position: [number, number, number];
  rotation: [number, number, number];
} {
  const degrees = 180 / Math.PI;
  const up = Math.min(1, Math.max(0, s.lift));
  // Levered back to break the earth loose, then level again as it comes up.
  const pry = Math.sin(Math.min(1, up / 0.62) * Math.PI) * 0.34;
  const carry = smooth(up, 0.45, 1);
  return {
    position: [
      carry * 0.05 * (1 - s.swing) + s.lean * 0.06 * carry,
      s.lift * 0.34 - 0.13 - s.depth * 0.05,
      0,
    ],
    rotation: [
      -carry * 0.3 * degrees,
      (0.35 - s.swing * 0.9) * degrees,
      (-pry - carry * 0.12 - s.lean * 0.3 + s.swing * 0.75) * degrees,
    ],
  };
}
