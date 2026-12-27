import * as THREE from "three";

import { ease, mesh, metal, TAU, v3 } from "../kit";
import { cabinet, frameMetal, gold, GREEN, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

/** Teeth for every unit of radius, so all gears fit each other. */
const TEETH = 20;
const DRIVER = { at: v3(-1.55, 1.35), r: 0.6 };
const FIRST = { at: v3(-0.86, 0.43), r: 0.55 };
const SECOND = { at: v3(0.456, 0.908), r: 0.85 };
const LAST = { at: v3(1.446, 2.228), r: 0.8 };
const PINS = [FIRST, SECOND];
/** The gears in the bin: the two that fit, and one that never does. */
const LOOSE = [0.85, 0.7, 0.55];
/** Their size while they lie in the bin. */
const STORED = 0.85;

function gear(r: number, color: number, parent: THREE.Object3D) {
  const n = Math.round(r * TEETH);
  const shape = new THREE.Shape();
  for (let i = 0; i < n; i++)
    for (const [t, d] of [
      [-0.28, -0.065],
      [-0.14, 0.06],
      [0.14, 0.06],
      [0.28, -0.065],
    ] as const) {
      const a = ((i + t) * TAU) / n;
      const [x, y] = [Math.cos(a) * (r + d), Math.sin(a) * (r + d)];
      if (i || t !== -0.28) shape.lineTo(x, y);
      else shape.moveTo(x, y);
    }
  shape.holes.push(new THREE.Path().absarc(0, 0, 0.12, 0, TAU, true));
  if (r > 0.5)
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5;
      const hole = new THREE.Path();
      hole.absarc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.15, 0, TAU, true);
      shape.holes.push(hole);
    }
  const g = new THREE.Group();
  parent.add(g);
  const body = { depth: 0.18, bevelSize: 0.015, bevelThickness: 0.02, curveSegments: 20 };
  mesh(new THREE.ExtrudeGeometry(shape, body), metal(color, 0.35), g, 0, 0, -0.09);
  const line = neon(GREEN);
  lit(new THREE.TorusGeometry(r * 0.78, 0.018, 6, 72), line, g, 0, 0, 0.12);
  return { g, line, n };
}

/** Gear train: put the right gears on the two empty pins, and the whole train runs. */
export const gears: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "GEAR TRAIN");
  const steel = frameMetal();
  const brass = gold();

  const driver = gear(DRIVER.r, 0xc9a25a, scene);
  driver.g.position.copy(DRIVER.at);
  mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.34, 20), steel, driver.g).rotation.x = Math.PI / 2;
  const last = gear(LAST.r, 0xc9a25a, scene);
  last.g.position.copy(LAST.at);
  medal.scale.setScalar(0.42);
  medal.position.copy(LAST.at).setZ(0.2);
  scene.add(medal);
  const halos = PINS.map(({ at }) => {
    mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.5, 24),
      brass,
      scene,
      at.x,
      at.y,
      -0.1,
    ).rotation.x = Math.PI / 2;
    const m = neon(0xffc94d, { transparent: true, opacity: 0.8 });
    lit(new THREE.TorusGeometry(0.24, 0.03, 8, 40), m, scene, at.x, at.y, -0.25);
    return m;
  });

  // The bin.
  mesh(new THREE.BoxGeometry(4.6, 2.2, 0.12), steel, scene, 0, -2.6, -0.4);
  lit(new THREE.BoxGeometry(4.6, 0.04, 0.02), neon(GREEN), scene, 0, -1.48, -0.32);
  const order = [0, 1, 2].sort(() => Math.random() - 0.5);
  // Side by side, with the same gap between all of them.
  let edge = -2.12;
  const homes: number[] = [];
  for (const i of order) {
    homes[i] = edge + LOOSE[i]! * STORED;
    edge += LOOSE[i]! * STORED * 2 + 0.31;
  }
  const loose = LOOSE.map((r, i) => {
    const part = gear(r, 0x2b8f6c, scene);
    const home = v3(homes[i], -2.6, 0.05);
    part.g.position.copy(home);
    part.g.scale.setScalar(STORED);
    return { ...part, r, home, pin: -1 };
  });

  const s = {
    held: -1,
    won: false,
    /** Which loose gear is on each pin. */
    on: [-1, -1],
    spot: (i: number) => ctx.project(loose[i]!.g.position),
    pin: (i: number) => ctx.project(PINS[i]!.at),
  };
  ctx.progress(0, 2);
  ctx.say("Two gears are missing.");

  const back = (i: number) => {
    const { g, home } = loose[i]!;
    const from = g.position.clone();
    ctx.tween(0.25, (t) => {
      g.position.lerpVectors(from, home, ease.out(t));
      g.scale.setScalar(1 + (STORED - 1) * t);
    });
  };
  function put(i: number) {
    const part = loose[i]!;
    const near = PINS.findIndex(
      ({ at }, k) =>
        s.on[k]! < 0 && Math.hypot(at.x - part.g.position.x, at.y - part.g.position.y) < 0.65,
    );
    if (near < 0) return back(i);
    const pin = PINS[near]!;
    if (Math.abs(part.r - pin.r) > 0.01) {
      sound.wrong();
      ctx.buzz([15, 25, 15]);
      ctx.say(part.r > pin.r ? "Too big for that pin." : "Too small. It doesn't reach.");
      ctx.miss();
      return back(i);
    }
    s.on[near] = i;
    part.pin = near;
    part.g.position.copy(pin.at);
    halos[near]!.color.setHex(GREEN);
    sound.clunk();
    ctx.buzz(20);
    const placed = s.on.filter((k) => k >= 0).length;
    ctx.progress(placed, 2);
    if (placed < 2) return ctx.say("It fits! One more.");
    s.won = true;
    ctx.say("It runs!");
    ctx.buzz([20, 30, 50]);
    ctx.after(1.1, () => present(ctx, v3(0, 0.3, 2), 1.4));
  }

  /** The angle that puts gear `b`'s gap where gear `a`, turned by `turn`, has a tooth. */
  const mesh2 = (a: THREE.Vector3, na: number, turn: number, b: THREE.Vector3, nb: number) => {
    const way = Math.atan2(b.y - a.y, b.x - a.x);
    return way + Math.PI - (Math.PI - na * (way - turn)) / nb;
  };
  let spin = 0;
  let rate = 0.5;
  const hum = ctx.loop({ freq: 90, osc: "sawtooth" });
  return {
    state: s,
    down(p) {
      const at = s.won ? null : ctx.hit(p, 0.05);
      if (!at) return;
      const far = loose.map((o) =>
        o.pin < 0 ? Math.hypot(o.g.position.x - at.x, o.g.position.y - at.y) : 9,
      );
      const i = far.indexOf(Math.min(...far));
      if (far[i]! > loose[i]!.r + 0.3) return;
      s.held = i;
      loose[i]!.g.scale.setScalar(1);
      sound.click();
    },
    move(p) {
      const at = s.held < 0 ? null : ctx.hit(p, 0.25);
      // A little above the finger, so it stays in view.
      if (at) loose[s.held]!.g.position.set(at.x, at.y + 0.35, 0.25);
    },
    up() {
      if (s.held < 0) return;
      const i = s.held;
      s.held = -1;
      put(i);
    },
    update(dt, time) {
      run(bulbs, time);
      rate += ((s.won ? 2.6 : 0.5) - rate) * dt * 3;
      spin -= rate * dt;
      hum.set(s.won ? 0.03 : 0);
      driver.g.rotation.z = spin;
      const [a, b] = s.on.map((i) => loose[i]);
      if (a) a.g.rotation.z = mesh2(DRIVER.at, driver.n, spin, FIRST.at, a.n);
      if (a && b) {
        b.g.rotation.z = mesh2(FIRST.at, a.n, a.g.rotation.z, SECOND.at, b.n);
        last.g.rotation.z = mesh2(SECOND.at, b.n, b.g.rotation.z, LAST.at, last.n);
      } else if (b) b.g.rotation.z = mesh2(LAST.at, last.n, 0, SECOND.at, b.n);
      halos.forEach((m, i) => (m.opacity = s.on[i]! >= 0 ? 0.4 : 0.8 + Math.sin(time * 5) * 0.2));
    },
  };
};
