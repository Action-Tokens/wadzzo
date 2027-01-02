import { ViroTrackingState, type ViroWebRenderer } from "@reactvision/viro-web-renderer";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import * as THREE from "three";

import type { HuntPiece } from "../hunts";
import { CAMERA_LONG_FOV_DEG } from "../projection";
import { ViroBody } from "./body";

/**
 * What ReactVision draws, and from where. Its own tracker isn't used here: on the web that follows
 * nothing before one has stepped sideways, and pins are to be seen at once. The phone's own compass
 * and GPS turn and move the camera instead, as they always have.
 */
export class ViroStage {
  private bodies: readonly ViroBody[] = [];
  private listeners = new Set<() => void>();
  private renderer: ViroWebRenderer | null = null;
  private lens = "";
  private paused = false;

  constructor(private video: HTMLVideoElement | null) {}

  // For `useSyncExternalStore`: which pins there are. How they move goes past React.
  listen = (heard: () => void) => {
    this.listeners.add(heard);
    return () => this.listeners.delete(heard);
  };
  list = () => this.bodies;
  private set(bodies: readonly ViroBody[]) {
    this.bodies = bodies;
    for (const heard of this.listeners) heard();
  }

  add(pin: ArPin, piece: HuntPiece | null) {
    const body = new ViroBody(pin, piece, () => this.set(this.bodies.filter((b) => b !== body)));
    this.set([...this.bodies, body]);
    return body;
  }

  attach(renderer: ViroWebRenderer) {
    this.renderer = renderer;
    const { scene } = renderer;
    scene.initAR();
    this.lens = "";
    this.pause(this.paused);
  }

  /** A game is over the scene: next to nothing is drawn, so the phone runs one 3D scene, not two. */
  pause(paused: boolean) {
    this.paused = paused;
    this.renderer?.scene.setMaxFrameRate(paused ? 1 : 0);
  }

  detach() {
    this.renderer = null;
  }

  /** The renderer's lens is the phone's: the longer side of its picture sees `CAMERA_LONG_FOV_DEG`. */
  private focus(width: number, height: number) {
    const lens = `${width}x${height}`;
    if (lens === this.lens) return;
    this.lens = lens;
    const f = Math.max(width, height) / 2 / Math.tan((CAMERA_LONG_FOV_DEG * Math.PI) / 360);
    this.renderer?.scene.arSetCameraIntrinsics(f, f, width / 2, height / 2, width, height);
  }

  render(camera: THREE.PerspectiveCamera) {
    const scene = this.renderer?.scene;
    if (!scene) return;
    const { video } = this;
    if (video && video.videoWidth > 0) this.focus(video.videoWidth, video.videoHeight);
    else if (camera.aspect > 0) this.focus(Math.round(1000 * camera.aspect), 1000);
    const { x, y, z, w } = camera.quaternion;
    const at = camera.position;
    scene.arSetPose(x, y, z, w, at.x, at.y, at.z, ViroTrackingState.Normal);
    for (const body of this.bodies) body.draw(scene, camera);
  }
}
