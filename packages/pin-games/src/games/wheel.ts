import * as THREE from "three";

import { COLOR, matte, mesh, metal, painted, shortTurn, v3 } from "../kit";
import {
  bulbsAt,
  circle,
  frameMetal,
  gold,
  GREEN,
  lit,
  neon,
  nightGreen,
  rays,
  run,
  sign,
} from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const PEGS = 6;
const R = 1.65;
const PEG = 0.95;
const CY = 0.75;
const WAIT_Y = -2.72;
const FLY_S = 0.13;
/** Pegs closer than this touch (in turns of the wheel). A little less with every miss. */
const GAP = 0.27;

/** Peg wheel: fire six pegs into the turning wheel without hitting one that is already in. */
export const wheel: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.2, 9.6, v3(0, 0.35, 0), 0, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const steel = frameMetal();
  const brass = gold();
  const bulbs = sign("PEG WHEEL", scene, 4.2, 4.35, 0);

  const turning = new THREE.Group();
  turning.position.y = CY;
  scene.add(turning);
  const face = painted(1024, 1024, (g) => {
    nightGreen(g, 1024, 1024, 512, 512);
    rays(g, 512, 512, 800);
  });
  mesh(new THREE.CylinderGeometry(R, R, 0.4, 80), steel, turning, 0, 0, -0.1).rotation.x =
    Math.PI / 2;
  mesh(
    new THREE.CircleGeometry(R - 0.05, 80),
    new THREE.MeshStandardMaterial({ map: face, roughness: 1, envMapIntensity: 0.4 }),
    turning,
    0,
    0,
    0.11,
  );
  const edgeMat = neon(GREEN);
  lit(new THREE.TorusGeometry(R, 0.05, 10, 110), edgeMat, turning, 0, 0, 0.1);
  bulbs.push(...bulbsAt(circle(16, R - 0.22, 0.14), turning));
  medal.scale.setScalar(0.95);
  medal.position.set(0, CY, 0.25);
  scene.add(medal);

  const stem = new THREE.CylinderGeometry(0.045, 0.045, PEG, 12);
  const knob = new THREE.SphereGeometry(0.15, 20, 14);
  /** A peg pointing up at the wheel, its tip at the group's origin. */
  function peg(color: number) {
    const g = new THREE.Group();
    mesh(stem, metal(COLOR.chrome, 0.25), g, 0, -PEG / 2, 0);
    lit(knob, neon(color), g, 0, -PEG, 0);
    return g;
  }
  // The launcher under the wheel.
  mesh(new THREE.BoxGeometry(1.5, 0.35, 0.7), steel, scene, 0, -4.05, 0);
  lit(new THREE.BoxGeometry(1.52, 0.05, 0.72), neon(GREEN), scene, 0, -3.95, 0);
  for (const x of [-0.3, 0.3]) mesh(new THREE.BoxGeometry(0.1, 1, 0.2), brass, scene, x, -3.5, 0);
  const guide = neon(GREEN, { transparent: true, opacity: 0.2, depthWrite: false });
  lit(new THREE.PlaneGeometry(0.1, 1.9), guide, scene, 0, -1.9, -0.05);

  const s = {
    phase: "aim" as "aim" | "fly" | "won",
    turn: 0,
    speed: 1.25,
    misses: 0,
    /** Where the pegs are on the wheel. */
    at: [] as number[],
    /** A peg fired now finds room. */
    free: false,
  };
  const gap = () => Math.max(0.17, GAP - s.misses * 0.02);
  const room = (a: number) => s.at.every((b) => Math.abs(shortTurn(a - b)) > gap());
  function stick(g: THREE.Object3D, a: number) {
    s.at.push(a);
    turning.add(g);
    // Its tip a little inside the rim, pointing at the middle.
    g.position.set(Math.cos(a) * (R - 0.08), Math.sin(a) * (R - 0.08), 0);
    g.rotation.set(0, 0, a + Math.PI / 2);
  }
  // Two are in it from the start.
  for (const a of [0.4, 3.3]) stick(peg(0xffc94d), a);

  let ready = peg(0xb6ffd6);
  ready.position.set(0, WAIT_Y, 0);
  scene.add(ready);
  const bounced: { g: THREE.Object3D; vx: number; vy: number }[] = [];
  let placed = 0;
  ctx.progress(0, PEGS);
  ctx.say("Tap to fire a peg into the wheel.");

  function reload() {
    ready = peg(0xb6ffd6);
    scene.add(ready);
    ctx.tween(0.14, (t) => ready.position.set(0, WAIT_Y - 0.7 * (1 - t), 0));
    s.phase = "aim";
  }
  function land() {
    const a = shortTurn(-Math.PI / 2 - s.turn);
    if (!room(a)) {
      s.misses++;
      sound.wrong();
      ctx.buzz([15, 30, 15]);
      ctx.say("It hit another peg! Aim for a gap.");
      ctx.particles.emit(ready.position.clone(), {
        count: 14,
        color: 0xffd98a,
        speed: 3,
        size: 0.05,
      });
      bounced.push({ g: ready, vx: Math.random() < 0.5 ? -2.4 : 2.4, vy: -1 });
      ctx.miss();
      ctx.after(0.3, reload);
      s.phase = "fly";
      return;
    }
    stick(ready, a);
    placed++;
    ctx.progress(placed, PEGS);
    sound.clunk();
    ctx.buzz(18);
    ctx.shake(0.05);
    ctx.particles.emit(v3(0, CY - R, 0.2), {
      count: 12,
      color: COLOR.lime,
      speed: 2.5,
      size: 0.05,
    });
    if (placed < PEGS) {
      ctx.say(
        placed === PEGS - 1
          ? "Last one!"
          : placed === 1
            ? "Good. Mind the other pegs."
            : "It's in!",
      );
      // It turns the other way now and then, never faster than you can follow.
      if (placed === 3) s.speed = -1.35;
      ctx.after(0.08, reload);
      return;
    }
    s.phase = "won";
    ctx.say("All six are in!");
    ctx.after(0.4, () => present(ctx, v3(0, CY - 0.3, 2), 1.45));
  }

  return {
    state: s,
    down() {
      if (s.phase !== "aim") return;
      s.phase = "fly";
      sound.twang();
      ctx.tween(
        FLY_S,
        (t) => ready.position.set(0, WAIT_Y + (CY - R + 0.08 - WAIT_Y) * t, 0),
        land,
      );
    },
    update(dt, time) {
      run(bulbs, time);
      s.turn += s.speed * (s.phase === "won" ? 0.3 : 1) * dt;
      turning.rotation.z = s.turn;
      s.free = s.phase === "aim" && room(shortTurn(-Math.PI / 2 - s.turn - s.speed * FLY_S));
      guide.opacity = s.free ? 0.35 : 0.1;
      if (s.phase !== "won") medal.rotation.y = Math.sin(time * 1.2) * 0.25;
      for (const b of bounced) {
        if (!b.g.visible) continue;
        b.vy -= 14 * dt;
        b.g.position.x += b.vx * dt;
        b.g.position.y += b.vy * dt;
        b.g.rotation.z += b.vx * 3 * dt;
        b.g.visible = b.g.position.y > -9;
      }
    },
  };
};
