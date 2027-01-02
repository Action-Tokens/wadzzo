import { describe, expect, it } from "vitest";

import { cardFit } from "./pinSize";
import { cameraFrustum } from "./projection";

const TALL = 500 / 1024;
const RADIUS = 2.7;
const pinAt = (range: number) => ({ radius: RADIUS / range, rise: 1.7 / range });

describe("cardFit", () => {
  for (const [name, w, h] of [
    ["a phone's whole screen", 390, 844],
    ["in Safari, with its bars", 393, 710],
    ["a small phone", 360, 640],
  ] as const) {
    const { vFovDeg } = cameraFrustum(w, h, 1080 / 1920);
    const view = { vFovDeg, aspect: w / h };
    const up = Math.tan((vFovDeg * Math.PI) / 360);

    it(`stands on top of the pin, never over it: ${name}`, () => {
      for (const range of [14, 20, 45, 75, 200]) {
        const { width, foot } = cardFit(view, TALL, pinAt(range));
        expect(foot).toBeGreaterThan(RADIUS / range);
        expect(foot).toBeLessThan((RADIUS / range) * 1.1);
        expect(width).toBeLessThanOrEqual(2 * up * view.aspect * 0.921);
        expect(width).toBeGreaterThanOrEqual(0.32);
      }
    });

    it(`stays on the screen however near the pin, held level or aimed at it: ${name}`, () => {
      for (const range of [5, 8, 14, 20, 75]) {
        const { rise, radius } = pinAt(range);
        const { width, foot } = cardFit(view, TALL, { rise, radius });
        expect(rise + foot).toBeGreaterThanOrEqual(-1e-9);
        expect(rise + foot + width * TALL).toBeLessThanOrEqual(up * 0.901);
        expect(foot + width * TALL).toBeLessThanOrEqual(up * 0.661);
      }
    });
  }
});
