import type * as THREE from "three";

/** The pin a hit in the scene belongs to: a pin can have parts, such as a puzzle piece's badge. */
export function findPinId(object: THREE.Object3D | null | undefined): string | null {
  for (let o = object; o; o = o.parent) {
    const id = o.userData.pinId as string | undefined;
    if (id) return id;
  }
  return null;
}
