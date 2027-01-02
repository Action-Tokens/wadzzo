import { describe, expect, it } from "vitest";

import {
  moveSpade,
  restingSpade,
  type Spade,
  spadePose,
  spadeRests,
} from "@wadzzo/ar-core/ar/spade";

function run(s: Spade, input: Parameters<typeof moveSpade>[1], seconds: number) {
  let threw = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const next = moveSpade(s, input, 1 / 60);
    s = next.spade;
    if (next.threw) threw++;
  }
  return { s, threw };
}

describe("the spade", () => {
  it("rests in the ground until it is used", () => {
    expect(spadeRests(run(restingSpade(), { strokes: 0, hand: null }, 1).s)).toBe(true);
    expect(spadePose(restingSpade()).position[1]).toBeLessThan(0);
  });

  it("comes out with the thumb and throws each load once", () => {
    const pushed = run(restingSpade(), { strokes: 1, hand: { lift: 0, lean: 0 } }, 0.3).s;
    expect(pushed.loaded).toBe(true);
    const lifted = run(pushed, { strokes: 1, hand: { lift: 1, lean: 0 } }, 1);
    expect(lifted.threw).toBe(1);
    expect(lifted.s.loaded).toBe(false);
    expect(spadePose(lifted.s).position[1]).toBeGreaterThan(0.1);
  });

  it("digs by itself for a stroke without a thumb, then rests", () => {
    const { s, threw } = run(restingSpade(), { strokes: 1, hand: null }, 3);
    expect(threw).toBe(1);
    expect(spadeRests(s)).toBe(true);
  });
});
