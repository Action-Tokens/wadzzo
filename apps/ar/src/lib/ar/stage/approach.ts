import { type Look, type Seek, seek, startSeek } from "@wadzzo/ar-core/ar/seek";
import type * as THREE from "three";

/** The way to a buried piece (`seek`), and where its site stands meanwhile. */
export class Approach {
  private now: Seek = startSeek();
  private homeAt: THREE.Vector3 | null = null;
  /** Where the shovel stands, from the eye. */
  private planted: THREE.Vector3 | null = null;

  /** `place` is where it is drawn; it is moved. */
  constructor(private place: THREE.Vector3) {}

  get stage() {
    return this.now.stage;
  }

  get held() {
    return this.now.held;
  }

  get home() {
    this.homeAt ??= this.place.clone();
    return this.homeAt;
  }

  /**
   * One step on. `look` is null out of range: the area is only marked then. From the moment it is
   * found, the site stands `ahead` of the eye instead of at the spot, and goes along with it: GPS
   * wandering must not take it away from under the thumb.
   */
  step(look: Look | null, dt: number, eye: THREE.Vector3, ahead: THREE.Vector3) {
    this.now = look ? seek(this.now, look, dt) : startSeek();
    const { x, z } = this.home;
    if (this.stage === "find") {
      this.planted = null;
      this.place.setX(x).setZ(z);
      return;
    }
    if (this.stage === "ground" || !this.planted) this.planted = ahead.clone();
    this.place.setX(eye.x + this.planted.x).setZ(eye.z + this.planted.z);
  }
}
