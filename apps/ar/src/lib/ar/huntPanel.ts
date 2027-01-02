/**
 * How tall the treasure map is over the camera view (docs/hunts): away, under half of the screen, or
 * most of it.
 */
export type PanelSize = "closed" | "half" | "full";

const SHARE = { half: 0.42, full: 0.7 } as const;

/** Heights in pixels on a screen this tall. Without a map it is only ever as tall as its clue. */
export function panelHeights(screen: number, clue: number, map = true): Record<PanelSize, number> {
  if (!map) return { closed: 0, half: clue, full: clue };
  const half = Math.max(clue, Math.round(screen * SHARE.half));
  return { closed: 0, half, full: Math.max(half, Math.round(screen * SHARE.full)) };
}

/** Near the spot the camera gets the room; the gap keeps a wobbling GPS from flipping it. */
const NEAR_M = 100;
const FAR_M = 130;

/** The size an open map takes by itself: large while the spot is far, smaller when it's near. */
export function sizeFor(distance: number | null, was: PanelSize): PanelSize {
  if (distance === null) return was;
  if (distance <= NEAR_M) return "half";
  if (distance >= FAR_M) return "full";
  return was;
}

/** Where a dragged panel comes to rest: the size nearest to where the flick was taking it. */
export function restingSize(
  heights: Record<PanelSize, number>,
  height: number,
  /** Upwards, pixels a second. */
  speed: number,
): PanelSize {
  const to = height + speed * 0.18;
  return (["closed", "half", "full"] as const).reduce((a, b) =>
    Math.abs(heights[b] - to) < Math.abs(heights[a] - to) ? b : a,
  );
}
