import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { bearingDegrees, distanceMeters, offsetBy } from "@wadzzo/ar-core/ar/geo";

import { LocationBased } from "../augmented-reality/locationbased-ar/location-based.js";

const PLACES = { Dhaka: 23.94, "New York": 40.71, Oslo: 59.91, Sydney: -33.87, equator: 0 };

describe("pins stand at their real distance and direction", () => {
  for (const [place, lat] of Object.entries(PLACES))
    it(place, () => {
      const camera = new THREE.PerspectiveCamera();
      const locar = new LocationBased(new THREE.Scene(), camera);
      const start = { lat, lng: 90.3 };
      locar.fakeGps(start.lng, start.lat);
      // Also after walking 60 m: the scene keeps its first origin.
      for (const me of [start, offsetBy(start, 60, 200)]) {
        locar.fakeGps(me.lng, me.lat);
        for (const metres of [3, 25, 75, 200])
          for (const bearing of [0, 45, 100, 230, 315]) {
            const pin = offsetBy(me, metres, bearing);
            const mesh = new THREE.Object3D();
            locar.add(mesh, pin.lng, pin.lat, 0);
            const [x, z] = [
              mesh.position.x - camera.position.x,
              mesh.position.z - camera.position.z,
            ];
            expect(Math.abs(Math.hypot(x, z) - distanceMeters(me, pin))).toBeLessThan(0.05);
            const drawn = (Math.atan2(x, -z) * 180) / Math.PI;
            const off = ((drawn - bearingDegrees(me, pin) + 540) % 360) - 180;
            expect(Math.abs(off)).toBeLessThan(0.05);
          }
      }
    });
});
