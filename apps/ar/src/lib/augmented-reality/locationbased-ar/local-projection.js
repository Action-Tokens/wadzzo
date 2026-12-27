// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck

/** The Earth's radius `distanceMeters` uses (@wadzzo/ar-core/ar/geo), so what is drawn agrees with it. */
const RADIUS_M = 6_371_000;
const RAD = Math.PI / 180;

/**
 * Longitude and latitude as real metres east and north of the first place given.
 *
 * It replaced spherical Mercator, a map projection whose "metres" grow away from the equator: pins
 * stood 9% too far at 24 degrees north, 30% at 40 and twice as far at 60.
 */
class LocalProjection {
  constructor() {
    this.origin = null;
  }

  project(lon, lat) {
    this.origin ??= { lon, lat };
    const east = ((lon - this.origin.lon + 540) % 360) - 180;
    return [
      east * RAD * RADIUS_M * Math.cos(((lat + this.origin.lat) / 2) * RAD),
      (lat - this.origin.lat) * RAD * RADIUS_M,
    ];
  }
}

export { LocalProjection };
