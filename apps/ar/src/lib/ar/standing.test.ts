import { distanceMeters, offsetBy } from "@wadzzo/ar-core/ar/geo";
import type { Coords, GeoFix } from "@wadzzo/ar-core/ar/types";
import { describe, expect, it } from "vitest";

import { glide, standing } from "./standing";

const HOME = { lat: 23.94, lng: 90.298 };
const reading = (metres: number, bearing: number, over: Partial<GeoFix> = {}): GeoFix => ({
  ...offsetBy(HOME, metres, bearing),
  accuracy: 8,
  heading: null,
  speed: 0,
  timestamp: 0,
  ...over,
});

describe("where the fan stands", () => {
  it("is the first reading", () => {
    expect(distanceMeters(standing(null, reading(5, 90)), reading(5, 90))).toBeLessThan(0.01);
  });

  it("doesn't change while readings wander around a phone held still", () => {
    let at: Coords = HOME;
    for (const [m, b] of [
      [3, 20],
      [7, 200],
      [6, 90],
      [5, 310],
    ] as const)
      at = standing(at, reading(m, b));
    expect(at).toBe(HOME);
  });

  it("keeps up with a walk", () => {
    let at: Coords = HOME;
    for (let m = 1; m <= 40; m++) at = standing(at, reading(m, 0, { speed: 1.3 }));
    expect(distanceMeters(at, reading(40, 0))).toBeLessThan(1.6);
  });

  it("follows a walk on a phone that doesn't tell its speed, no further behind than its error", () => {
    let at: Coords = HOME;
    for (let m = 1; m <= 40; m++) at = standing(at, reading(m, 0, { speed: null }));
    expect(distanceMeters(at, reading(40, 0))).toBeLessThan(8.1);
  });

  it("puts a rough first reading right", () => {
    const rough = standing(null, reading(50, 90, { accuracy: 60 }));
    expect(distanceMeters(standing(rough, reading(0, 0, { accuracy: 5 })), HOME)).toBeLessThan(5.1);
  });
});

describe("the way there", () => {
  it("is a glide, the same at any frame rate", () => {
    const run = (fps: number) => {
      const at = { x: 0, z: 0 };
      for (let i = 0; i < fps; i++) glide(at, { x: 10, z: 0 }, 1 / fps);
      return at.x;
    };
    expect(run(60)).toBeCloseTo(run(20), 5);
    expect(run(60)).toBeGreaterThan(8);
    expect(run(60)).toBeLessThan(10);
  });

  it("is a jump when it is no walk", () => {
    const at = { x: 0, z: 0 };
    glide(at, { x: 500, z: 0 }, 1 / 60);
    expect(at.x).toBe(500);
  });
});
