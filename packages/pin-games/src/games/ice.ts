import * as THREE from "three";

import { COLOR, ease, mesh, metal, painted, rand, TAU, v3 } from "../kit";
import { frameMetal, gold, GREEN, lit, neon, run, sign } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const [W, H, D] = [3.5, 4, 1.3];
const FRONT = D / 2;
/** Damage for a strike on the glowing crack, and anywhere else. The block breaks at 1. */
const GOOD = 0.2;
const PLAIN = 0.07;
/** How close to the crack counts: bigger than it looks, a thumb is not a needle. */
const CLOSE = 0.6;
const PIECES = 5;

/** Ice breaker: strike the glowing crack until the block bursts and lets the pin go. */
export const ice: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(5.4, 8, v3(0, -0.35, 0), 6, 30);
  const bulbs = sign("ICE BREAKER", scene, 4.4, -3.35, 0.3);
  const steel = frameMetal();
  mesh(new THREE.BoxGeometry(4.1, 0.35, 1.9), steel, scene, 0, -2.45, 0);
  lit(new THREE.BoxGeometry(4.12, 0.05, 1.92), neon(GREEN), scene, 0, -2.35, 0);

  // The pin, frozen in the middle with a cold light behind it.
  medal.scale.setScalar(1.05);
  scene.add(medal);
  const cold = new THREE.PointLight(0x9fd8ff, 18, 9);
  cold.position.set(0, 0.4, -1.6);
  scene.add(cold);

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x63c6f2,
    transparent: true,
    opacity: 0.38,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.8,
    depthWrite: false,
  });
  // A rough-cut block: a box whose corners and edges are pushed about.
  const cut = new THREE.BoxGeometry(W, H, D, 4, 4, 2);
  const at = cut.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const wobble = Math.sin(x * 5.1 + y * 3.7 + z * 2.3) * 0.09;
    const corner = Math.abs(x) > W / 2 - 0.1 && Math.abs(y) > H / 2 - 0.1 ? 0.88 : 1;
    at.setXYZ(i, x * corner + wobble, y * corner + wobble, z);
  }
  cut.computeVertexNormals();
  const block = new THREE.Group();
  scene.add(block);
  lit(cut, glass, block);
  // Bright edges, so the block reads as ice over any camera picture.
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(cut, 24),
    new THREE.LineBasicMaterial({ color: 0xc9f1ff, transparent: true, opacity: 0.55 }),
  );
  block.add(edges);
  const air = new THREE.SphereGeometry(0.04, 8, 6);
  const airMat = neon(0xe8f8ff, { transparent: true, opacity: 0.45, depthWrite: false });
  for (let i = 0; i < 22; i++)
    lit(air, airMat, block, rand(-1.5, 1.5), rand(-1.8, 1.8), rand(-0.4, 0.5)).scale.setScalar(
      rand(0.4, 1.4),
    );

  // Cracks are drawn on the front face as they are made.
  const PX = 512;
  let paint: CanvasRenderingContext2D | undefined;
  const cracks = painted(PX, PX, (g) => (paint = g));
  lit(
    new THREE.PlaneGeometry(W - 0.1, H - 0.1),
    neon(0xffffff, { map: cracks, transparent: true, depthWrite: false }),
    block,
    0,
    0,
    FRONT + 0.03,
  );
  function crack(x: number, y: number, size: number) {
    const g = paint!;
    const [cx, cy] = [(x / W + 0.5) * PX, (0.5 - y / H) * PX];
    g.lineCap = "round";
    for (let arm = 0; arm < 6 + size * 3; arm++) {
      let [px, py, a] = [cx, cy, rand(0, TAU)];
      for (let k = 0; k < 3 + size * 2; k++) {
        const [nx, ny] = [px + Math.cos(a) * rand(12, 30), py + Math.sin(a) * rand(12, 30)];
        g.strokeStyle = `rgba(240,251,255,${0.95 - k * 0.09})`;
        g.lineWidth = Math.max(1, 1.5 + size * 1.2 - k * 0.4);
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(nx, ny);
        g.stroke();
        [px, py] = [nx, ny];
        a += rand(-0.7, 0.7);
      }
    }
    cracks.needsUpdate = true;
  }

  // The weak spot: a pulsing ring and a star of cracks.
  const weak = new THREE.Group();
  weak.position.z = FRONT + 0.08;
  scene.add(weak);
  const ringMat = neon(GREEN, { transparent: true });
  const halo = neon(GREEN, { transparent: true, opacity: 0.25, depthWrite: false });
  const ring = lit(new THREE.TorusGeometry(0.42, 0.045, 10, 48), ringMat, weak);
  lit(new THREE.CircleGeometry(0.4, 40), halo, weak);
  const starArm = new THREE.PlaneGeometry(0.035, 0.5);
  for (let i = 0; i < 5; i++)
    lit(starArm, neon(0xffffff), weak, 0, 0, 0.01).rotation.z = (i * Math.PI) / 5 + 0.2;

  // The pick.
  const pick = new THREE.Group();
  scene.add(pick);
  const head = mesh(
    new THREE.ConeGeometry(0.13, 0.7, 20),
    metal(COLOR.chrome, 0.25),
    pick,
    0,
    0.35,
  );
  head.rotation.x = Math.PI;
  mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 24), gold(), pick, 0, 0.75);
  mesh(new THREE.CylinderGeometry(0.15, 0.12, 1.2, 24), steel, pick, 0, 1.4);
  lit(new THREE.TorusGeometry(0.15, 0.03, 8, 28), neon(GREEN), pick, 0, 1.75).rotation.x =
    Math.PI / 2;
  const REST = v3(1.55, -1.55, 1.3);
  pick.position.copy(REST);
  pick.rotation.set(0.7, 0, -0.45);

  const s = {
    damage: 0,
    broken: false,
    busy: false,
    /** The glowing crack on the canvas. */
    spot: () => ctx.project(weak.position),
  };
  function moveWeak() {
    const old = weak.position.clone();
    do weak.position.set(rand(-1.15, 1.15), rand(-1.4, 1.4), FRONT + 0.08);
    while (weak.position.distanceTo(old) < 1.1);
  }
  moveWeak();
  ctx.progress(0, PIECES);

  type Shard = { m: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3 };
  let shards: Shard[] = [];
  function burst() {
    s.broken = true;
    block.visible = weak.visible = pick.visible = false;
    sound.shatter();
    ctx.buzz([40, 30, 90]);
    ctx.shake(0.4);
    ctx.say("It's free!");
    const shapes = [0.2, 0.32, 0.46].map((r) => new THREE.TetrahedronGeometry(r));
    shards = Array.from({ length: 44 }, (_, i) => {
      const m = lit(shapes[i % 3]!, glass, scene);
      m.position.set(rand(-W / 2, W / 2), rand(-H / 2, H / 2), rand(-FRONT, FRONT));
      return {
        m,
        v: v3(m.position.x * rand(1, 2.6), m.position.y * rand(0.6, 1.6) + rand(0, 3), rand(0, 4)),
        spin: v3(rand(-7, 7), rand(-7, 7), rand(-7, 7)),
      };
    });
    ctx.particles.emit(v3(0, 0, 0.6), {
      count: 90,
      color: 0xd8f3ff,
      speed: 6,
      size: 0.06,
      life: 1,
    });
    ctx.after(0.35, () => present(ctx, v3(0, 0, 1.8), 1.35));
  }

  function strike(x: number, y: number) {
    s.busy = true;
    const good = Math.hypot(x - weak.position.x, y - weak.position.y) < CLOSE;
    const from = pick.position.clone();
    const to = v3(x, y, FRONT + 0.05);
    ctx.tween(
      0.11,
      (t) => pick.position.lerpVectors(from, to, t * t),
      () => {
        s.damage = Math.min(1, s.damage + (good ? GOOD : PLAIN) + 1e-9);
        crack(x, y, good ? 2 : 0.5);
        ctx.particles.emit(to, {
          count: good ? 26 : 8,
          color: 0xd8f3ff,
          speed: good ? 4.5 : 2.5,
          size: 0.05,
        });
        sound.tick(good ? 1500 : 2600, good ? 0.35 : 0.16);
        if (good) sound.thud();
        ctx.buzz(good ? 30 : 10);
        ctx.shake(good ? 0.14 : 0.04);
        ctx.progress(Math.min(PIECES, Math.floor(s.damage * PIECES + 1e-6)), PIECES);
        if (s.damage >= 1) return burst();
        ctx.say(good ? "Crack! Hit the next one." : "Aim for the glowing crack.");
        if (good) moveWeak();
        ctx.tween(
          0.16,
          (t) => pick.position.lerpVectors(to, REST, ease.out(t) * 0.55),
          () => (s.busy = false),
        );
      },
    );
  }

  return {
    state: s,
    down(p) {
      if (s.broken || s.busy) return;
      const hit = ctx.hit(p, FRONT);
      if (hit && Math.abs(hit.x) < W / 2 + 0.1 && Math.abs(hit.y) < H / 2 + 0.1)
        strike(hit.x, hit.y);
    },
    update(dt, time) {
      run(bulbs, time);
      const beat = 0.5 + Math.sin(time * 5) * 0.5;
      ring.scale.setScalar(1 + beat * 0.16);
      ringMat.opacity = 0.7 + beat * 0.3;
      halo.opacity = 0.14 + beat * 0.22;
      if (!s.broken) medal.rotation.y = Math.sin(time * 0.8) * 0.12;
      if (!s.busy) pick.position.lerp(REST, 1 - Math.exp(-dt * 6));
      for (const { m, v, spin } of shards) {
        if (!m.visible) continue;
        v.y -= 12 * dt;
        m.position.addScaledVector(v, dt);
        m.rotation.x += spin.x * dt;
        m.rotation.y += spin.y * dt;
        if (m.position.y < -9) m.visible = false;
      }
    },
  };
};
