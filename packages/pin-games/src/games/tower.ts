import * as THREE from "three";

import { mesh, metal, rand, v3 } from "../kit";
import { frameMetal, gold, GREEN, lit, neon, run, sign } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const FLOORS = 6;
const TALL = 0.6;
const DEEP = 1.3;
const BASE_Y = -2.55;
const START_W = 2.7;
const MIN_W = 0.9;
/** Off by less than this is a perfect drop: nothing is cut, and the slab grows back a little. */
const PERFECT = 0.16;
const SWING = 2;
const floorY = (i: number) => BASE_Y + (i + 0.5) * TALL;

/** Tower: tap to drop each sliding slab on the one below, and build up to the pin. */
export const tower: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6, 8.8, v3(0, -0.15, 0), 8, 30);
  const bulbs = sign("TOWER", scene, 3.4, -3.75, 0.5);
  const steel = frameMetal();
  const brass = gold();
  mesh(new THREE.BoxGeometry(START_W + 0.5, 0.4, DEEP + 0.4), steel, scene, 0, BASE_Y - 0.22, 0);
  lit(
    new THREE.BoxGeometry(START_W + 0.52, 0.05, DEEP + 0.42),
    neon(GREEN),
    scene,
    0,
    BASE_Y - 0.1,
    0,
  );

  // The pin waits on top, in a ring of light.
  const PIN = v3(0, floorY(FLOORS) + 0.85, 0);
  medal.scale.setScalar(0.72);
  medal.position.copy(PIN);
  scene.add(medal);
  const halo = lit(
    new THREE.TorusGeometry(0.92, 0.035, 8, 64),
    neon(GREEN),
    scene,
    PIN.x,
    PIN.y,
    0,
  );

  const box = new THREE.BoxGeometry(1, TALL - 0.04, DEEP);
  const strip = new THREE.BoxGeometry(1, 0.05, 0.02);
  /** A slab: each floor a lighter green than the last, with a lit line along its front. */
  function slab(floor: number, w: number, x: number) {
    const g = new THREE.Group();
    const green = new THREE.Color(0x0f4d3c).lerp(new THREE.Color(0x35c98a), floor / FLOORS);
    mesh(box, metal(green.getHex(), 0.42, { metalness: 0.5 }), g);
    lit(strip, neon(0xb6ffd6), g, 0, TALL / 2 - 0.1, DEEP / 2 + 0.01);
    lit(strip, neon(0xffd98a), g, 0, -TALL / 2 + 0.1, DEEP / 2 + 0.01);
    g.scale.x = w;
    g.position.set(x, floorY(floor), 0);
    scene.add(g);
    return g;
  }
  // The two lines the next slab has to land between.
  const guides = [-1, 1].map((side) => ({
    side,
    m: lit(
      new THREE.BoxGeometry(0.03, TALL * 1.5, 0.03),
      neon(0xffd98a, { transparent: true, opacity: 0.75 }),
      scene,
      0,
      0,
      DEEP / 2 + 0.03,
    ),
  }));
  const posts = [-1, 1].map((side) =>
    mesh(
      new THREE.SphereGeometry(0.09, 16, 12),
      brass,
      scene,
      side * (START_W / 2 + 0.2),
      BASE_Y,
      DEEP / 2 + 0.15,
    ),
  );
  posts.forEach((p) => (p.castShadow = false));

  const s = {
    phase: "slide" as "slide" | "drop" | "won",
    floor: 0,
    w: START_W,
    /** The middle of the tower's top, and of the sliding slab. */
    top: 0,
    x: -SWING,
    clock: 0,
    from: 1,
  };
  let moving = slab(0, s.w, s.x);
  type Falling = { m: THREE.Object3D; vx: number; vy: number; spin: number };
  let falling: Falling[] = [];
  const fall = (m: THREE.Object3D, side: number) =>
    falling.push({ m, vx: side * rand(0.8, 1.6), vy: 0, spin: -side * rand(1.5, 3) });
  ctx.progress(0, FLOORS);
  ctx.say("Tap to drop the slab.");

  function next() {
    s.phase = "slide";
    s.clock = 0;
    s.from = -s.from;
    s.x = -SWING * s.from;
    moving = slab(s.floor, s.w, s.x);
  }
  function land() {
    const off = s.x - s.top;
    const left = s.w - Math.abs(off);
    const side = Math.sign(off) || 1;
    if (left < 0.25) {
      // Missed the tower: only this slab is lost.
      fall(moving, side);
      sound.wrong();
      ctx.say("Missed! Try that one again.");
      ctx.miss();
      s.phase = "drop";
      ctx.after(0.55, next);
      return;
    }
    const perfect = Math.abs(off) < PERFECT;
    if (perfect) {
      s.w = Math.min(START_W, s.w + 0.15);
      s.x = s.top;
      sound.chime();
      ctx.buzz([12, 20, 30]);
      ctx.particles.emit(v3(s.top, floorY(s.floor), DEEP / 2), {
        count: 24,
        color: 0xb6ffd6,
        size: 0.05,
      });
    } else {
      // The part that hangs over is cut off and falls.
      const kept = Math.max(MIN_W, left);
      const cut = slab(s.floor, Math.abs(off), s.top + side * (s.w / 2 + Math.abs(off) / 2));
      fall(cut, side);
      s.top += off / 2;
      s.w = kept;
      s.x = s.top;
      sound.clunk();
      ctx.buzz(20);
      ctx.shake(0.06);
    }
    moving.scale.x = s.w;
    moving.position.x = s.x;
    s.floor++;
    ctx.progress(s.floor, FLOORS);
    if (s.floor === FLOORS) {
      s.phase = "won";
      guides.forEach((g) => (g.m.visible = false));
      halo.visible = false;
      ctx.say("You reached it!");
      ctx.after(0.35, () => present(ctx, v3(0, 0.4, 2), 1.3));
      return;
    }
    ctx.say(
      perfect ? "Perfect!" : s.w < 1.3 ? "Careful, it's getting narrow." : "Good. Keep going.",
    );
    s.phase = "drop";
    ctx.after(0.22, next);
  }

  return {
    state: s,
    down() {
      if (s.phase === "slide" && s.clock > 0.12) land();
    },
    update(dt, time) {
      run(bulbs, time);
      if (s.phase !== "won") {
        medal.position.y = PIN.y + Math.sin(time * 1.8) * 0.07;
        medal.rotation.y = Math.sin(time * 1.3) * 0.5;
        halo.position.y = medal.position.y;
      }
      if (s.phase === "slide") {
        s.clock += dt;
        s.x = -Math.cos(s.clock * (1.7 + s.floor * 0.12)) * SWING * s.from;
        moving.position.x = s.x;
      }
      for (const g of guides)
        g.m.position.set(s.top + (g.side * s.w) / 2, floorY(s.floor) - TALL * 0.4, DEEP / 2 + 0.03);
      falling = falling.filter((f) => {
        f.vy -= 14 * dt;
        f.m.position.x += f.vx * dt;
        f.m.position.y += f.vy * dt;
        f.m.rotation.z += f.spin * dt;
        f.m.visible = f.m.position.y > -10;
        return f.m.visible;
      });
    },
  };
};
