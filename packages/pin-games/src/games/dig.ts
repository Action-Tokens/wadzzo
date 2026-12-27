import * as THREE from "three";

import { matte, mesh, metal, painted, rand, TAU, v3 } from "../kit";
import { gold, run, tray } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const SIZE = 4.4;
const PX = 512;
/** Half the brush's width: a thumb hides a lot, so it is wide. */
const BRUSH = 0.46;
const PIN_R = 1.35;
/** The share of the pin that has to be clear. The rest falls away by itself. */
const ENOUGH = 0.86;
const LAMPS = 5;

/** Excavation: rub the earth away until the pin is free. */
export const dig: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(5.6, 8, v3(0, 0.7, 0), 4, 30);
  const bulbs = tray(scene, SIZE, "EXCAVATION");
  medal.scale.setScalar(PIN_R);
  medal.position.z = -0.1;
  scene.add(medal);

  // The earth: painted once, then rubbed out where the brush goes.
  let g!: CanvasRenderingContext2D;
  const earth = painted(PX, PX, (c) => {
    g = c;
    c.fillStyle = "#5a4027";
    c.fillRect(0, 0, PX, PX);
    for (let i = 0; i < 5000; i++) {
      c.fillStyle = ["#6d4f31", "#4a341f", "#7d5d3b", "#3d2a18"][i % 4]!;
      const s = rand(1, 5);
      c.fillRect(rand(0, PX), rand(0, PX), s, s);
    }
    for (let i = 0; i < 46; i++) {
      const [x, y, r] = [rand(0, PX), rand(0, PX), rand(5, 17)];
      c.fillStyle = "rgba(20,12,6,.5)";
      c.beginPath();
      c.ellipse(x + 2, y + 4, r, r * 0.75, 0, 0, TAU);
      c.fill();
      c.fillStyle = ["#8d8577", "#a0978a", "#756c5f"][i % 3]!;
      c.beginPath();
      c.ellipse(x, y, r, r * 0.75, 0, 0, TAU);
      c.fill();
    }
  });
  const earthMat = new THREE.MeshStandardMaterial({
    map: earth,
    transparent: true,
    roughness: 1,
    metalness: 0,
  });
  const ground = mesh(new THREE.PlaneGeometry(SIZE, SIZE), earthMat, scene, 0, 0, 0.2);
  ground.castShadow = false;

  const brush = new THREE.Group();
  brush.position.set(1.5, -1.5, 0.5);
  brush.rotation.set(0.5, 0, -0.5);
  scene.add(brush);
  mesh(new THREE.CylinderGeometry(0.2, 0.34, 0.5, 20), matte(0xe3c991), brush, 0, 0.25, 0);
  mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.2, 24), gold(), brush, 0, 0.58, 0);
  mesh(new THREE.CylinderGeometry(0.1, 0.17, 1.2, 20), metal(0x1d2b2c, 0.4), brush, 0, 1.25, 0);

  // Points spread over the pin; each is clear once the brush has been over it.
  const spots: { x: number; y: number; clear: boolean }[] = [];
  for (let x = -PIN_R; x <= PIN_R; x += 0.15)
    for (let y = -PIN_R; y <= PIN_R; y += 0.15)
      if (Math.hypot(x, y) < PIN_R) spots.push({ x, y, clear: false });

  const s = { clear: 0, won: false, spots };
  let last: THREE.Vector3 | null = null;
  let dirty = false;
  let speed = 0;
  let shown = 0;
  const rustle = ctx.loop({ freq: 1500, q: 0.7 });
  ctx.progress(0, LAMPS);

  function rub(to: THREE.Vector3) {
    const from = last ?? to;
    const at = (v: number) => (v / SIZE + 0.5) * PX;
    g.globalCompositeOperation = "destination-out";
    g.lineCap = "round";
    // A soft edge first, then the middle.
    for (const [width, alpha] of [
      [1.25, 0.35],
      [1, 1],
    ] as const) {
      g.strokeStyle = `rgba(0,0,0,${alpha})`;
      g.lineWidth = ((BRUSH * 2 * width) / SIZE) * PX;
      g.beginPath();
      g.moveTo(at(from.x), PX - at(from.y));
      g.lineTo(at(to.x) + 0.01, PX - at(to.y));
      g.stroke();
    }
    dirty = true;
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const len = dx * dx + dy * dy;
    let clear = 0;
    for (const p of spots) {
      if (!p.clear) {
        const t = len
          ? Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.y - from.y) * dy) / len))
          : 0;
        p.clear = Math.hypot(p.x - from.x - dx * t, p.y - from.y - dy * t) < BRUSH;
      }
      if (p.clear) clear++;
    }
    s.clear = clear / spots.length;
    speed += Math.sqrt(len);
    if (len > 0.002)
      ctx.particles.emit(v3(to.x, to.y, 0.4), {
        count: 3,
        color: 0x8a6540,
        speed: 2,
        size: 0.06,
        life: 0.6,
        gravity: 9,
      });
    brush.position.set(to.x, to.y, 0.45);
    last = to;

    const lamps = Math.min(LAMPS, Math.floor((s.clear / ENOUGH) * LAMPS + 1e-6));
    if (lamps > shown) {
      shown = lamps;
      ctx.progress(lamps, LAMPS);
      ctx.buzz(12);
      if (lamps === 2) ctx.say("There's something here!");
      if (lamps === 4) ctx.say("Nearly free.");
    }
    if (s.clear >= ENOUGH) free();
  }
  function free() {
    s.won = true;
    last = null;
    ctx.progress(LAMPS, LAMPS);
    ctx.say("You dug it up!");
    ctx.buzz([20, 30, 50]);
    ctx.shake(0.15);
    sound.thud();
    ctx.particles.emit(v3(0, 0, 0.5), { count: 70, color: 0x8a6540, speed: 5, size: 0.08 });
    brush.visible = false;
    ctx.tween(0.35, (t) => (earthMat.opacity = 1 - t));
    ctx.after(0.35, () => present(ctx, v3(0, 0, 1.6), 1.6));
  }

  return {
    state: s,
    down(p) {
      if (s.won) return;
      last = null;
      const at = ctx.hit(p, 0.2);
      if (at) rub(at);
    },
    move(p) {
      const at = last && !s.won ? ctx.hit(p, 0.2) : null;
      if (at) rub(at);
    },
    up() {
      last = null;
    },
    update(dt, time) {
      run(bulbs, time);
      // One upload a frame, however many touches there were.
      if (dirty) earth.needsUpdate = true;
      dirty = false;
      rustle.set(s.won ? 0 : Math.min(0.14, (speed / dt) * 0.02));
      speed = 0;
      if (!last) brush.rotation.z = -0.5 + Math.sin(time * 2) * 0.08;
      medal.rotation.y = s.won ? medal.rotation.y : 0;
    },
  };
};
