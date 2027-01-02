import { describe, expect, it } from "vitest";

import {
  DIG_STROKES,
  digDepth,
  moveHand,
  shovelLift,
  startHand,
  STROKE_PX,
} from "@wadzzo/ar-core/ar/dig";

/** The strokes a thumb makes going through these heights, a few pixels at a time. */
function dig(...ys: number[]) {
  let hand = startHand(ys[0]!);
  let strokes = 0;
  for (let i = 1; i < ys.length; i++) {
    const [from, to] = [ys[i - 1]!, ys[i]!];
    for (let k = 1; k <= 20; k++) {
      const next = moveHand(hand, from + ((to - from) * k) / 20);
      hand = next.hand;
      if (next.stroke) strokes++;
    }
  }
  return strokes;
}

describe("digging", () => {
  it("counts each push down once", () => {
    expect(dig(300, 380, 300, 380, 300, 380)).toBe(3);
  });

  it("works starting with a slide up", () => {
    expect(dig(300, 200, 300)).toBe(1);
  });

  it("does not count one long slide down more than once", () => {
    expect(dig(100, 700)).toBe(1);
  });

  it("ignores a trembling thumb", () => {
    expect(dig(300, 306, 297, 308, 296, 307)).toBe(0);
  });

  it("counts a push of exactly the needed length", () => {
    expect(moveHand(startHand(0), STROKE_PX).stroke).toBe(true);
  });

  it("lifts the shovel with the thumb, and follows a thumb that goes on", () => {
    expect(shovelLift(300, 300).lift).toBe(0);
    expect(shovelLift(300, 277).lift).toBeCloseTo(0.5);
    const up = shovelLift(300, 100);
    expect(up.lift).toBe(1);
    expect(shovelLift(up.ground, 123).lift).toBeCloseTo(0.5);
    expect(shovelLift(300, 500)).toEqual({ ground: 500, lift: 0 });
  });

  it("is done after the last stroke and never deeper", () => {
    expect(digDepth(0)).toBe(0);
    expect(digDepth(DIG_STROKES - 1)).toBeLessThan(1);
    expect(digDepth(DIG_STROKES)).toBe(1);
    expect(digDepth(DIG_STROKES + 3)).toBe(1);
  });
});
