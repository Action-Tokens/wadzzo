import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import type { Anchor } from "./anchor";
import { disposeScene, rand } from "./kit";

export type Point = { x: number; y: number };
export type Burst = {
  count?: number;
  color?: number;
  speed?: number;
  size?: number;
  life?: number;
  gravity?: number;
};

const MAX_BITS = 240;

/** Sparks and dust: one instanced mesh, reused in a circle. */
function createParticles(scene: THREE.Scene) {
  const bits = Array.from({ length: MAX_BITS }, () => ({
    life: 0,
    max: 1,
    size: 0,
    gravity: 9,
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
  }));
  const im = new THREE.InstancedMesh(
    new THREE.TetrahedronGeometry(1),
    new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35, emissive: 0x222222 }),
    MAX_BITS,
  );
  im.frustumCulled = false;
  const o = new THREE.Object3D();
  const color = new THREE.Color();
  o.scale.setScalar(0);
  o.updateMatrix();
  for (let i = 0; i < MAX_BITS; i++) {
    im.setMatrixAt(i, o.matrix);
    im.setColorAt(i, color.set(0xffffff));
  }
  scene.add(im);
  let next = 0;
  let live = false;
  return {
    emit(at: THREE.Vector3, b: Burst = {}) {
      const { count = 12, speed = 3, size = 0.05, life = 0.8, gravity = 9 } = b;
      for (let n = 0; n < count; n++) {
        const i = next;
        next = (next + 1) % MAX_BITS;
        const bit = bits[i]!;
        bit.p.copy(at);
        bit.v
          .set(rand(-1, 1), rand(-1, 1), rand(-1, 1))
          .normalize()
          .multiplyScalar(speed * rand(0.3, 1));
        bit.life = bit.max = life * rand(0.6, 1.3);
        bit.size = size * rand(0.5, 1.5);
        bit.gravity = gravity;
        im.setColorAt(i, color.set(b.color ?? 0xffffff));
      }
      im.instanceColor!.needsUpdate = true;
      live = true;
    },
    update(dt: number) {
      if (!live) return;
      live = false;
      bits.forEach((bit, i) => {
        bit.life = Math.max(0, bit.life - dt);
        if (bit.life > 0) live = true;
        bit.v.y -= bit.gravity * dt;
        bit.p.addScaledVector(bit.v, dt);
        o.position.copy(bit.p);
        o.scale.setScalar(bit.size * (bit.life / bit.max));
        o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * The renderer, lights, camera and the maths between a finger and the 3D scene. With an `anchor` it
 * is drawn over the live camera and moves with the phone. Throws without WebGL.
 */
export function createStage(canvas: HTMLCanvasElement, anchor?: Anchor) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: Boolean(anchor),
    antialias: true,
    powerPreference: "high-performance",
  });
  // Two is sharp enough, and three costs a phone more than twice the work.
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  // Nothing behind the game but the live camera, or a plain dark colour where there is none.
  if (anchor) renderer.setClearColor(0x000000, 0);
  else scene.background = new THREE.Color(0x0b0f0d);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = 0.6;

  const key = new THREE.DirectionalLight(0xfff1dd, 2.2);
  key.position.set(-4, 9, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -5e-4;
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 10, bottom: -10, near: 1, far: 30 });
  const fill = new THREE.DirectionalLight(0x8fd8b0, 0.9);
  fill.position.set(6, 2, -5);
  scene.add(key, fill, new THREE.HemisphereLight(0x9fb4c0, 0x1a1712, 0.35));

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
  const size = { w: 1, h: 1 };
  let framing: (() => void) | null = null;
  const particles = createParticles(scene);
  const ray = new THREE.Raycaster();

  /**
   * Fits a `w` × `h` area around `target` in view, whatever the screen's shape. Over the live camera
   * `elevation` and `fov` are the phone's own.
   */
  function frame(w: number, h: number, target = new THREE.Vector3(), elevation = 0, fov = 35) {
    if (anchor) {
      anchor.setArea(w, h, target);
      // Only again when the phone is turned on its side: a small resize must not move the game.
      let wide: boolean | null = null;
      framing = () => {
        if (wide === size.w > size.h) return;
        wide = size.w > size.h;
        anchor.place(camera, size);
      };
      return framing();
    }
    framing = () => {
      camera.fov = fov;
      camera.aspect = size.w / size.h;
      const half = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
      const dist = Math.max(h / 2 / half, w / 2 / (half * camera.aspect));
      const up = THREE.MathUtils.degToRad(elevation);
      camera.position.set(target.x, target.y + Math.sin(up) * dist, target.z + Math.cos(up) * dist);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    framing();
  }

  function resize() {
    size.w = canvas.clientWidth || 1;
    size.h = canvas.clientHeight || 1;
    renderer.setSize(size.w, size.h, false);
    framing?.();
  }
  resize();

  return {
    renderer,
    scene,
    camera,
    particles,
    frame,
    resize,
    size,
    /** Where a point on the canvas (CSS pixels) lands on the plane z = `z`. */
    hit: (p: Point, z = 0) => {
      ray.setFromCamera(new THREE.Vector2((p.x / size.w) * 2 - 1, -(p.y / size.h) * 2 + 1), camera);
      return ray.ray.intersectPlane(
        new THREE.Plane(new THREE.Vector3(0, 0, 1), -z),
        new THREE.Vector3(),
      );
    },
    /** Where a point in the scene is on the canvas, in CSS pixels. */
    project: (v: THREE.Vector3): Point => {
      const p = v.clone().project(camera);
      return { x: ((p.x + 1) / 2) * size.w, y: ((1 - p.y) / 2) * size.h };
    },
    dispose() {
      disposeScene(scene);
      env.dispose();
      renderer.dispose();
      // Phones allow only a few live WebGL contexts, and the AR scene needs its own.
      renderer.forceContextLoss();
    },
  };
}

export type Stage = ReturnType<typeof createStage>;
