import * as THREE from "three";

import { clamp, cord, matte, mesh, metal, shortTurn, stretch, TAU, v3 } from "../kit";
import { bulbsAt, cabinet, circle, frameMetal, gold, GREEN, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const HUB = v3(0, -2.2, 0.15);
const WHEEL = 1.15;
const DEEP = -0.35;
const UP = 2.35;
/** Turning (radians) from the bottom to the top: about four rounds. */
const HAUL = TAU * 4;
/** Faster than this (radians a second) strains the rope. Kinder with every miss. */
const FAST = 11;
const FAST_PER_MISS = 2.5;
const COOL = new THREE.Color(GREEN);
const HOT = new THREE.Color(0xff6b5e);

/** Deep winch: circle the wheel clockwise to haul the pin up, smoothly. */
export const winch: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "DEEP WINCH");
  const steel = frameMetal();
  const brass = gold();

  // The floor the pin lies on, and the pulley over it.
  mesh(new THREE.BoxGeometry(4.7, 0.2, 0.5), steel, scene, 0, -0.95, -0.15);
  lit(new THREE.BoxGeometry(4.7, 0.04, 0.02), neon(GREEN), scene, 0, -0.86, 0.12);
  mesh(new THREE.BoxGeometry(1.4, 0.12, 0.2), brass, scene, 0, 3.72, 0);
  const pulley = mesh(new THREE.TorusGeometry(0.26, 0.09, 14, 40), brass, scene, 0, 3.45, 0.05);
  mesh(new THREE.BoxGeometry(0.06, 0.5, 0.06), steel, pulley);
  const rope = metal(0xe3c991, 0.8, { metalness: 0.1 });
  const lineUp = cord(0.035, rope, scene);
  const lineDown = cord(0.035, rope, scene);
  for (let i = 0; i < 6; i++)
    lit(
      new THREE.BoxGeometry(0.24, 0.03, 0.02),
      neon(GREEN),
      scene,
      -2.1,
      DEEP + ((UP - DEEP) * i) / 5,
      -0.35,
    );
  const mark = lit(
    new THREE.BoxGeometry(0.34, 0.08, 0.03),
    neon(0xffc94d),
    scene,
    -2.1,
    DEEP,
    -0.3,
  );

  // The wheel with its handle.
  const wheel = new THREE.Group();
  wheel.position.copy(HUB);
  scene.add(wheel);
  mesh(new THREE.TorusGeometry(WHEEL, 0.13, 18, 96), steel, wheel);
  const strainMat = neon(GREEN);
  lit(new THREE.TorusGeometry(WHEEL, 0.035, 8, 110), strainMat, wheel, 0, 0, 0.14);
  for (let i = 0; i < 3; i++)
    mesh(new THREE.BoxGeometry(WHEEL * 2, 0.11, 0.1), brass, wheel).rotation.z = (i * Math.PI) / 3;
  mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.3, 32), steel, wheel).rotation.x = Math.PI / 2;
  bulbs.push(...bulbsAt(circle(6, 0.17, 0.17), wheel, 0.03));
  mesh(
    new THREE.SphereGeometry(0.24, 24, 18),
    matte(0xffc94d, { roughness: 0.4 }),
    wheel,
    0,
    WHEEL,
    0.25,
  );
  // An arrow round the wheel: this way.
  const arrow = new THREE.Group();
  arrow.position.copy(HUB).setZ(0.1);
  scene.add(arrow);
  const hint = neon(GREEN, { transparent: true, opacity: 0.8 });
  lit(new THREE.TorusGeometry(WHEEL + 0.32, 0.025, 6, 60, 1.1), hint, arrow);
  const tip = new THREE.Shape([
    new THREE.Vector2(-0.13, 0),
    new THREE.Vector2(0.13, 0),
    new THREE.Vector2(0, -0.24),
  ]);
  lit(new THREE.ShapeGeometry(tip), hint, arrow, WHEEL + 0.32, 0, 0);

  medal.scale.setScalar(0.6);
  scene.add(medal);
  const s = {
    /** How far up, 0..1. */
    up: 0,
    turn: 0,
    speed: 0,
    strain: 0,
    held: false,
    slipping: false,
    won: false,
    misses: 0,
    hub: () => ctx.project(HUB),
    rim: () => ctx.project(v3(WHEEL, HUB.y, HUB.z)),
  };
  let last = 0;
  let moved = 0;
  let clicks = 0;
  /** How far it was turned back in one go; a little is only an unsteady hand. */
  let back = 0;
  let swing = 0;
  let lamps = 0;
  ctx.progress(0, 5);
  ctx.say("Circle the wheel clockwise.");
  const angle = (p: { x: number; y: number }) => {
    const at = ctx.hit(p, HUB.z);
    return at && Math.hypot(at.x - HUB.x, at.y - HUB.y) > 0.2
      ? Math.atan2(at.y - HUB.y, at.x - HUB.x)
      : null;
  };
  function slip() {
    s.slipping = true;
    s.held = false;
    s.misses++;
    s.strain = 0;
    sound.wrong();
    ctx.buzz([30, 30, 30]);
    ctx.say("Too fast! The rope slipped.");
    ctx.miss();
    const from = s.up;
    ctx.tween(
      0.6,
      (t) => (s.up = from * (1 - 0.35 * t)),
      () => (s.slipping = false),
    );
  }
  return {
    state: s,
    down(p) {
      const a = s.won || s.slipping ? null : angle(p);
      if (a === null) return;
      s.held = true;
      last = a;
      sound.click();
    },
    move(p) {
      const a = s.held ? angle(p) : null;
      if (a === null) return;
      moved += shortTurn(a - last);
      last = a;
    },
    up() {
      s.held = false;
    },
    update(dt, time) {
      run(bulbs, time);
      // Clockwise hauls; the ratchet holds it the other way.
      const by = Math.max(0, -moved);
      back = by > 0 || !s.held ? 0 : back + moved;
      if (back > 1) {
        back = 0;
        ctx.say("The other way round: clockwise.");
      }
      moved = 0;
      s.turn -= by;
      wheel.rotation.z = s.turn;
      s.speed += (by / dt - s.speed) * (1 - Math.exp(-dt * 8));
      hint.opacity = s.held ? 0.15 : 0.5 + Math.sin(time * 5) * 0.4;
      arrow.rotation.z = -((time * 1.2) % TAU);
      if (!s.won && !s.slipping) {
        const limit = FAST + s.misses * FAST_PER_MISS;
        // Rushing hauls no faster, it only strains the rope.
        s.up = clamp(s.up + Math.min(by, limit * dt) / HAUL, 0, 1);
        s.strain = clamp(s.strain + (s.speed > limit ? 1.6 : -1.2) * dt, 0, 1);
        clicks += by;
        if (clicks > 0.45) {
          clicks = 0;
          sound.tick(1400 + s.up * 900, 0.12);
          ctx.buzz(5);
        }
        if (s.strain > 0.3 && s.strain < 0.4) ctx.say("Easy! The rope is straining.");
        const on = Math.floor(s.up * 5 + 1e-6);
        if (on !== lamps) {
          lamps = on;
          ctx.progress(on, 5);
          if (on === 1) ctx.say("Good. Keep it smooth.");
        }
        if (s.strain >= 1) slip();
        else if (s.up >= 1) {
          s.won = true;
          ctx.progress(5, 5);
          ctx.say("It's up!");
          sound.clunk();
          ctx.buzz([20, 30, 50]);
          ctx.after(0.3, () => present(ctx, v3(0, 0.3, 2), 1.4));
        }
      }
      strainMat.color.copy(COOL).lerp(HOT, s.strain);
      swing += (s.strain * 0.35 - swing) * (1 - Math.exp(-dt * 5));
      const y = DEEP + (UP - DEEP) * s.up;
      mark.position.y = y;
      pulley.rotation.z = s.turn * 2;
      const x = Math.sin(time * 7) * swing;
      if (!s.won) {
        medal.position.set(x, y, 0);
        medal.rotation.set(0, Math.sin(time) * 0.3, -x * 0.4);
      }
      stretch(lineUp, v3(0.28, 3.45, 0), v3(0.28, HUB.y + 0.2, 0));
      lineDown.visible = !s.won;
      stretch(lineDown, v3(0, 3.35, 0), v3(x, y + 0.6, 0));
    },
  };
};
