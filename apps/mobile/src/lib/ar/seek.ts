// Copied from packages/ar-core/src/ar/seek.ts: keep in sync.
/**
 * ── From a hunt's spot in range to digging there (docs/hunts) ───────────────
 *
 * GPS is metres off, so a hole dug at a spot's exact place would stand somewhere in the distance.
 * Instead the area is marked where the spot is, the fan turns to it, then points the phone at the
 * ground, and the shovel goes in right there, in front of their feet.
 */
export type DigStage =
  /** The area is marked; the fan is still to turn to it. */
  | "find"
  /** Found: the fan is still to point the phone at the ground. */
  | "ground"
  /** The shovel is in the ground. */
  | "dig";

export type Seek = {
  stage: DigStage;
  /** How far the present step is held, 0 to 1. */
  held: number;
  /** Seconds turned well away from the area. */
  away: number;
};

export const startSeek = (): Seek => ({ stage: "find", held: 0, away: 0 });

/** Turned to the area: within this many degrees of it. */
const AIM_DEG = 14;
/** This near, GPS can't tell where it is: it is here, whichever way one faces. */
const HERE_M = 8;
/** Looking at the ground: this many degrees down or more. */
export const GROUND_DEG = 32;
/** A step counts once it is held this long, seconds, so sweeping past doesn't. */
const HOLD_S = 0.6;
/** Turned away this far for this long, one has to find it again. */
const AWAY_DEG = 70;
const AWAY_S = 1.5;

export type Look = {
  /** Degrees to the side of the area, either way. */
  aside: number;
  /** Metres to the spot. */
  distance: number;
  /** Degrees the phone looks down. Null when it can't tell: nobody is asked to point it then. */
  down: number | null;
};

/** The step `dt` seconds later. */
export function seek(was: Seek, look: Look, dt: number): Seek {
  if (was.stage === "dig") return was;
  const here = look.distance <= HERE_M;
  const done =
    was.stage === "find"
      ? here || Math.abs(look.aside) <= AIM_DEG
      : look.down === null || look.down >= GROUND_DEG;
  // Shaking for a moment doesn't start it over.
  const held = Math.min(1, Math.max(0, was.held + (done ? dt : -dt * 2) / HOLD_S));
  if (held >= 1) return { stage: was.stage === "find" ? "ground" : "dig", held: 0, away: 0 };
  const lost = was.stage === "ground" && !here && !done && Math.abs(look.aside) > AWAY_DEG;
  const away = lost ? was.away + dt : 0;
  return away >= AWAY_S ? startSeek() : { stage: was.stage, held, away };
}

/** How far in front of the fan the ground they look at is, metres: always within a shovel's reach. */
export function groundAhead(eyeHeight: number, down: number | null) {
  if (down === null) return 2.2;
  const far = eyeHeight / Math.tan((Math.max(1, down) * Math.PI) / 180);
  return Math.min(2.6, Math.max(1.2, far));
}
