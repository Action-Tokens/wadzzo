import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { findPinId } from "./findPinId";
import { coverCrop, createPieceMesh } from "./puzzlePiece";

// No network and no canvas here: the pictures never arrive, as when one can't be loaded.
const load = vi
  .spyOn(THREE.TextureLoader.prototype, "load")
  .mockImplementation(() => new THREE.Texture());

const make = (index: number, count: number) =>
  createPieceMesh({
    piece: { coverImage: "https://x.test/cover.jpg", index, count, title: "Hunt", joined: true },
    spotImage: "https://x.test/spot.jpg",
    size: 2,
    depth: 0.2,
  });

describe("a puzzle piece in 3D", () => {
  it("is as big as asked for, whatever the hunt's number of spots", () => {
    for (const count of [2, 7, 25]) {
      const { geometry } = make(count - 1, count);
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      expect(Math.max(size.x, size.y)).toBeGreaterThan(1.95);
      expect(Math.max(size.x, size.y)).toBeLessThan(2.15);
    }
  });

  it("is the spot's own picture, cut out in the piece's shape, with no coin on it", () => {
    load.mockClear();
    for (const index of [0, 3]) {
      const mesh = make(index, 4);
      const uv = mesh.geometry.attributes.uv!;
      const us = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
      const vs = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
      // The picture is spread over the whole piece, whichever piece of the puzzle it is.
      expect(Math.min(...us)).toBeCloseTo(0, 5);
      expect(Math.max(...us)).toBeCloseTo(1, 5);
      expect(Math.min(...vs)).toBeCloseTo(0, 5);
      expect(Math.max(...vs)).toBeCloseTo(1, 5);
      expect(mesh.children).toHaveLength(0);
    }
    expect(load.mock.calls.map(([url]) => decodeURIComponent(url))).toEqual([
      expect.stringContaining("https://x.test/spot.jpg"),
      expect.stringContaining("https://x.test/spot.jpg"),
    ]);
  });

  it("stays a plain coloured piece when the picture can't be loaded", () => {
    const [face] = make(0, 4).material as THREE.MeshStandardMaterial[];
    expect(face!.map).toBeNull();
    expect(face!.color.getHex()).toBe(0xe0b04c);
  });
});

describe("aiming at a pin", () => {
  it("finds the pin through its piece", () => {
    const mesh = make(0, 4);
    mesh.userData.pinId = "pin-1";
    mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
    const [hit] = ray.intersectObjects([mesh]);
    expect(findPinId(hit?.object)).toBe("pin-1");
  });

  it("finds nothing in the open air", () => {
    expect(findPinId(undefined)).toBeNull();
    expect(findPinId(new THREE.Object3D())).toBeNull();
  });
});

describe("cropping a picture to a frame", () => {
  it("keeps the middle, like the portal's preview", () => {
    expect(coverCrop(2, 1)).toEqual({ repeat: [0.5, 1], offset: [0.25, 0] });
    expect(coverCrop(0.5, 1)).toEqual({ repeat: [1, 0.5], offset: [0, 0.25] });
    expect(coverCrop(4 / 3, 4 / 3)).toEqual({ repeat: [1, 1], offset: [0, 0] });
  });
});
