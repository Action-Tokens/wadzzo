import { describe, expect, it } from "vitest";

import { autoHuntStart, HUNT_START_MAX_METRES } from "../hunt-geometry";
import { haversineMetres } from "../map-geometry";

describe("the start placed for a hunt made from taps", () => {
  const one = { lat: 23.8, lng: 90.4 };

  it("sits a short walk before spot 1, on the side away from spot 2", () => {
    const two = { lat: 23.8, lng: 90.4005 }; // about 51 m east
    const start = autoHuntStart([one, two]);
    expect(start.lng).toBeLessThan(one.lng);
    expect(start.lat).toBeCloseTo(one.lat, 6);
    // A quarter of the way to spot 2, mirrored.
    expect(haversineMetres(start, one)).toBeCloseTo(haversineMetres(one, two) / 4, 0);
  });

  it(`is never more than ${HUNT_START_MAX_METRES} m from spot 1`, () => {
    const far = { lat: 23.9, lng: 90.4 }; // about 11 km north
    const start = autoHuntStart([one, far]);
    expect(start.lat).toBeLessThan(one.lat);
    expect(haversineMetres(start, one)).toBeCloseTo(HUNT_START_MAX_METRES, 0);
  });

  it("goes a little south of a lone spot, or of spots in the same place", () => {
    for (const spots of [[one], [one, one]]) {
      const start = autoHuntStart(spots);
      expect(start.lat).toBeLessThan(one.lat);
      expect(start.lng).toBeCloseTo(one.lng, 9);
      expect(haversineMetres(start, one)).toBeGreaterThan(10);
    }
  });
});
