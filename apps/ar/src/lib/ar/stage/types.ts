import type { Look, DigStage } from "@wadzzo/ar-core/ar/seek";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import type * as THREE from "three";

import type { HuntPiece } from "../hunts";
import type { ShovelHand } from "../webgl/digSite";

/**
 * One pin in the AR view, whichever engine draws it. The screen (aiming, collecting, digging, its
 * whole look) only knows this, so changing the engine changes nothing else.
 */
export interface ArBody {
  readonly piece: HuntPiece | null;
  /** A hunt's piece still to be dug up, or being dug up. */
  readonly buried: boolean;
  /** Its shovel is in the ground in front of the fan. */
  readonly diggable: boolean;
  readonly stage: DigStage;
  /** Only the mark on the ground, no light or label: another pin's card is being read. */
  quiet: boolean;
  /** The pin's own place, whatever is drawn in front of the fan now. */
  readonly home: THREE.Vector3;
  getPin(): ArPin;
  /** Where it is drawn now. Nothing more than its place is to be read from it. */
  getMesh(): THREE.Object3D;
  approach(look: Look | null, dt: number, eye: THREE.Vector3, ahead: THREE.Vector3): void;
  setStrokes(strokes: number, hand: ShovelHand | null): void;
  setRangeInfo(distanceM: number, inRange: boolean): void;
  open(): void;
  close(): void;
  placeCard(width: number, foot: number): void;
  aimedAtCard(raycaster: THREE.Raycaster): boolean;
  update(camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}
