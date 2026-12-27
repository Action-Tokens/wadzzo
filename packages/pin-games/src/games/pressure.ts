import * as THREE from "three";

import { clamp, mesh, painted, TAU, v3 } from "../kit";
import { cabinet, frameMetal, gold, GREEN, lit, neon, nightGreen, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const DIAL = v3(0, 1.35, 0);
const R = 1.75;
const STAGES = 3;
/** Seconds in the green for each of the three locks. */
const NEEDED = 1.5;
const PUMP = 0.13;
const HALF = 0.105;
const HALF_PER_MISS = 0.025;
/** The gauge runs from lower left over the top to lower right. */
const at = (v: number) => ((215 - 250 * v) * Math.PI) / 180;

/** Pressure lock: tap to pump, and keep the needle in the green until all three locks open. */
export const pressure: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "PRESSURE LOCK");
  const steel = frameMetal();
  const brass = gold();

  // The gauge.
  const face = painted(512, 512, (g) => {
    nightGreen(g, 512, 512, 256, 256);
    g.translate(256, 256);
    for (let i = 0; i <= 25; i++) {
      const a = -at(i / 25);
      g.strokeStyle = i > 22 ? "#ff6b5e" : "#d9ffe8";
      g.lineWidth = i % 5 ? 3 : 7;
      const r = i % 5 ? 188 : 176;
      g.beginPath();
      g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      g.lineTo(Math.cos(a) * 206, Math.sin(a) * 206);
      g.stroke();
    }
  });
  mesh(
    new THREE.CylinderGeometry(R + 0.12, R + 0.12, 0.25, 80),
    steel,
    scene,
    DIAL.x,
    DIAL.y,
    -0.3,
  ).rotation.x = Math.PI / 2;
  lit(new THREE.CircleGeometry(R, 80), neon(0xffffff, { map: face }), scene, DIAL.x, DIAL.y, -0.16);
  mesh(new THREE.TorusGeometry(R + 0.04, 0.1, 14, 100), brass, scene, DIAL.x, DIAL.y, -0.1);
  const zoneMat = neon(GREEN, { transparent: true, opacity: 0.75 });
  const zone = lit(new THREE.BufferGeometry(), zoneMat, scene, DIAL.x, DIAL.y, -0.14);
  const needle = new THREE.Group();
  needle.position.copy(DIAL).setZ(0.12);
  scene.add(needle);
  const needleMat = neon(0xffc94d);
  lit(new THREE.BoxGeometry(1.3, 0.07, 0.05), needleMat, needle, 0.75, 0, 0);
  medal.scale.setScalar(0.5);
  medal.position.copy(DIAL).setZ(0.12);
  scene.add(medal);

  // The three locks, and the pump.
  const locks = [-1, 0, 1].map((x) => {
    mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 0.2, 40),
      steel,
      scene,
      x * 0.95,
      -1.15,
      -0.25,
    ).rotation.x = Math.PI / 2;
    const m = neon(0x143d31);
    lit(new THREE.CircleGeometry(0.2, 32), m, scene, x * 0.95, -1.15, -0.13);
    return m;
  });
  mesh(new THREE.CylinderGeometry(0.55, 0.62, 1.1, 48), steel, scene, 0, -3.35, 0);
  lit(new THREE.TorusGeometry(0.57, 0.03, 8, 56), neon(GREEN), scene, 0, -2.82, 0).rotation.x =
    Math.PI / 2;
  const plunger = new THREE.Group();
  scene.add(plunger);
  mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 20), brass, plunger, 0, -2.6, 0);
  mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.5, 24), brass, plunger, 0, -2.02, 0).rotation.z =
    Math.PI / 2;

  const s = {
    phase: "pump" as "pump" | "burst" | "won",
    v: 0,
    target: 0.55,
    half: HALF,
    stage: 0,
    charge: 0,
    misses: 0,
  };
  let push = 0;
  let pressed = 0;
  const hiss = ctx.loop({ freq: 3200, q: 0.6 });
  function setZone() {
    s.half = Math.min(0.18, HALF + s.misses * HALF_PER_MISS);
    zone.geometry.dispose();
    zone.geometry = new THREE.RingGeometry(
      R - 0.42,
      R - 0.1,
      48,
      1,
      at(s.target + s.half),
      (s.half * 2 * 250 * Math.PI) / 180,
    );
  }
  setZone();
  ctx.progress(0, STAGES);
  ctx.say("Tap to pump it up to the green.");

  function burst() {
    s.phase = "burst";
    s.misses++;
    s.charge = 0;
    sound.whoosh();
    sound.wrong();
    ctx.buzz([40, 30, 40]);
    ctx.shake(0.15);
    ctx.say("Too much! It blew off. Tap more slowly.");
    ctx.particles.emit(v3(0, 3, 0.3), {
      count: 36,
      color: 0xffffff,
      speed: 4,
      size: 0.08,
      gravity: -1,
    });
    ctx.miss();
    push = 0;
    setZone();
    const from = s.v;
    ctx.tween(
      0.8,
      (t) => (s.v = from * (1 - t)),
      () => (s.phase = "pump"),
    );
  }
  function unlock() {
    locks[s.stage]!.color.setHex(0xffc94d);
    s.stage++;
    s.charge = 0;
    ctx.progress(s.stage, STAGES);
    sound.clunk();
    ctx.buzz([20, 30, 40]);
    if (s.stage < STAGES) {
      ctx.say(s.stage === 1 ? "One open. The green moved!" : "Last lock!");
      s.target = [0.55, 0.36, 0.72][s.stage]!;
      return setZone();
    }
    s.phase = "won";
    ctx.say("It's open!");
    ctx.shake(0.1);
    ctx.after(0.4, () => present(ctx, v3(0, 0.3, 2), 1.4));
  }
  return {
    state: s,
    down() {
      if (s.phase !== "pump") return;
      push += PUMP;
      pressed = 1;
      sound.thud();
      ctx.buzz(10);
    },
    update(dt, time) {
      run(bulbs, time);
      pressed = Math.max(0, pressed - dt * 5);
      plunger.position.y = -pressed * 0.5;
      let inside = false;
      if (s.phase === "pump") {
        const give = Math.min(push, dt * 1.1);
        push -= give;
        s.v = clamp(s.v + give - (0.07 + s.v * 0.13) * dt, 0, 1);
        inside = Math.abs(s.v - s.target) < s.half;
        s.charge = clamp(s.charge + (inside ? dt / NEEDED : -dt * 0.25), 0, 1);
        if (s.v >= 0.97) burst();
        else if (s.charge >= 1) unlock();
      }
      hiss.set(s.phase === "pump" ? s.v * 0.025 : 0);
      if (s.phase === "pump")
        locks[s.stage]!.color.setHex(0x143d31).lerp(new THREE.Color(GREEN), s.charge);
      zoneMat.opacity = inside ? 1 : 0.55 + Math.sin(time * 5) * 0.15;
      needleMat.color.setHex(inside ? 0xffffff : 0xffc94d);
      needle.rotation.z = at(s.v) + (s.phase === "won" ? 0 : Math.sin(time * TAU * 7) * 0.008);
      if (s.phase !== "won") medal.rotation.y = Math.sin(time * 1.3) * 0.2;
    },
  };
};
