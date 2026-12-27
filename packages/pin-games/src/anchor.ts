import * as THREE from "three";

import { clamp } from "./kit";

/** Where the phone's camera is and which way it looks, in a level world (y up, metres). */
export interface ArView {
  forward: readonly [number, number, number];
  up: readonly [number, number, number];
  /** The angle of the world the screen shows from top to bottom, in degrees. */
  fov: number;
  /** Where the phone is, when the AR engine can tell. A web page only knows how it is turned. */
  position?: readonly [number, number, number];
}

export type ReadView = () => ArView | null;

/** No motion data (a computer, or motion not allowed): the game stays straight ahead. */
const LEVEL: ArView = { forward: [0, 0, -1], up: [0, 1, 0], fov: 55 };
/** How far in front of the fan the game stands, and how far the phone is held from the body. */
const DISTANCE_M = 2;
const ARM_M = 0.35;
/** The game stands upright up to this much looking up or down; past it, it leans to face the fan. */
const MAX_SLANT = THREE.MathUtils.degToRad(20);
const MAX_PITCH = THREE.MathUtils.degToRad(60);

/**
 * Keeps a game at one spot in the real world: it is put in front of the fan once, and from then on
 * the 3D camera moves as the phone does. The games never notice, they are built round their own
 * (0, 0, 0) as ever.
 */
export function createAnchor(read: ReadView, bars: () => { top: number; bottom: number }) {
  const phone = new THREE.Quaternion();
  const toGame = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const origin = new THREE.Vector3();
  const home = new THREE.Vector3();
  const body = new THREE.Vector3();
  const from = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const v = new THREE.Vector3();
  let area = { w: 1, h: 1, target: new THREE.Vector3() };
  let perMetre = 1;
  let live = false;

  const turned = (now: ArView) =>
    phone.setFromRotationMatrix(
      matrix.lookAt(origin, v.set(...now.forward), new THREE.Vector3(...now.up)),
    );

  /** Puts the game in front of the fan, wherever they are looking now. */
  function place(camera: THREE.PerspectiveCamera, size: { w: number; h: number }) {
    const seen = read();
    live = seen !== null;
    const now = seen ?? LEVEL;
    const { top, bottom } = bars();
    const tanV = Math.tan(THREE.MathUtils.degToRad(now.fov) / 2);
    const tanH = (tanV * size.w) / size.h;

    // Which way the fan faces. Looking almost straight down (or up), the phone's top edge tells.
    const steep = clamp(now.forward[1], -1, 1);
    const flat = 1 - Math.abs(steep);
    const yaw = Math.atan2(
      -(now.forward[0] * flat - now.up[0] * steep),
      -(now.forward[2] * flat - now.up[2] * steep),
    );
    // The middle of the space between the bars, not of the screen.
    const pitch = clamp(
      Math.asin(steep) + Math.atan(((bottom - top) / size.h) * tanV),
      -MAX_PITCH,
      MAX_PITCH,
    );
    const slant = clamp(pitch, -MAX_SLANT, MAX_SLANT);
    toGame.setFromEuler(new THREE.Euler(pitch - slant, yaw, 0, "YXZ")).invert();

    const free = Math.max(0.4, (size.h - top - bottom) / size.h);
    const distance = Math.max(area.h / 2 / (tanV * free), area.w / 2 / tanH);
    perMetre = distance / DISTANCE_M;
    home.set(0, -Math.sin(slant), Math.cos(slant)).multiplyScalar(distance).add(area.target);
    from.set(...(now.position ?? [0, 0, 0]));
    // Without a position, the phone swings round the body as the fan turns.
    turned(now).premultiply(toGame);
    body
      .set(0, 0, ARM_M * perMetre)
      .applyQuaternion(phone)
      .add(home);
    follow(camera, size);
  }

  /** Moves the 3D camera to where the phone is now. */
  function follow(camera: THREE.PerspectiveCamera, size: { w: number; h: number }) {
    const now = read();
    // The first motion data can come a moment after the game opened.
    if (now && !live) return place(camera, size);
    const at = now ?? LEVEL;
    if (!now && live) return; // a gap in the data: stay as we were
    camera.quaternion.copy(turned(at).premultiply(toGame));
    if (at.position) {
      spot
        .set(...at.position)
        .sub(from)
        .applyQuaternion(toGame);
      camera.position.copy(home).addScaledVector(spot, perMetre);
    } else {
      camera.position
        .set(0, 0, -ARM_M * perMetre)
        .applyQuaternion(camera.quaternion)
        .add(body);
    }
    camera.fov = at.fov;
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  return {
    place,
    follow,
    setArea: (w: number, h: number, target: THREE.Vector3) => {
      area = { w, h, target: target.clone() };
    },
    /** Out of view: which way to turn, as an angle on the screen (0 = right, clockwise). */
    away(camera: THREE.PerspectiveCamera): number | null {
      camera.worldToLocal(v.copy(area.target));
      const angle = Math.atan2(-v.y, v.x);
      if (v.z > -0.1) return angle;
      v.applyMatrix4(camera.projectionMatrix);
      return Math.abs(v.x) > 1 || Math.abs(v.y) > 1 ? angle : null;
    },
  };
}

export type Anchor = ReturnType<typeof createAnchor>;
