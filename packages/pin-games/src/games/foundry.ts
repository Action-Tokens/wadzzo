import * as THREE from "three";

import { clamp, matte, mesh, painted, TAU, v3 } from "../kit";
import { cabinet, frameMetal, gold, lit, neon, run } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const POT = v3(-0.95, 2.1, 0.1);
/** The pot's lip, from its hinge. */
const LIP = v3(0.72, 0.42, 0);
const MOULD_Y = -1.65;
const MOULD_R = 1.3;
/** Dragging this far tips the pot all the way. */
const FULL = 2.2;
/** It starts to run here, and full is this much of the mould a second. */
const RUNS = 0.22;
const RATE = 0.3;
/** Gold takes this long to fall. */
const FALL_S = 0.3;
/** Between the green marks. They move apart with every miss. */
const LOW = 0.74;
const HIGH = 0.9;
const WIDER = 0.035;
const HOT = 0xffb13d;

/** Foundry: drag down to pour the gold, and stop when it is between the green marks. */
export const foundry: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const bulbs = cabinet(scene, "FOUNDRY");
  const steel = frameMetal();
  const brass = gold();

  // The pot on its hinge, seen from the side.
  const pot = new THREE.Group();
  pot.position.copy(POT);
  scene.add(pot);
  const side = new THREE.Shape(
    [
      [-0.72, 0.42],
      [-0.6, -0.55],
      [-0.4, -0.72],
      [0.4, -0.72],
      [0.6, -0.55],
      [0.72, 0.42],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  const body = { depth: 0.5, bevelSize: 0.05, bevelThickness: 0.05, curveSegments: 4 };
  mesh(new THREE.ExtrudeGeometry(side, body), steel, pot, 0, 0, -0.25);
  mesh(new THREE.BoxGeometry(1.6, 0.12, 0.66), brass, pot, 0, 0.4, 0);
  mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.8, 24), brass, pot).rotation.x = Math.PI / 2;
  const hot = neon(HOT);
  lit(new THREE.BoxGeometry(1.3, 0.07, 0.5), hot, pot, 0, 0.48, 0);
  for (const [i, x] of [-0.35, 0, 0.35].entries())
    lit(new THREE.BoxGeometry(0.06, 0.3 - (i % 2) * 0.08, 0.02), hot, pot, x, -0.35, 0.31);
  mesh(new THREE.BoxGeometry(0.16, 1.9, 0.16), steel, scene, POT.x, 3.05, -0.25);

  // The mould: a round hollow, painted anew as it fills.
  mesh(new THREE.BoxGeometry(3.5, 3.3, 0.3), steel, scene, 0, MOULD_Y - 0.1, -0.3);
  mesh(new THREE.TorusGeometry(MOULD_R + 0.06, 0.09, 14, 90), brass, scene, 0, MOULD_Y, -0.1);
  const PX = 256;
  let g!: CanvasRenderingContext2D;
  const gauge = painted(PX, PX, (c) => (g = c));
  const inside = lit(
    new THREE.CircleGeometry(MOULD_R, 72),
    neon(0xffffff, { map: gauge }),
    scene,
    0,
    MOULD_Y,
    -0.12,
  );
  const streamMat = neon(HOT);
  const stream = lit(new THREE.BoxGeometry(1, 1, 0.1), streamMat, scene, 0, 0, 0.05);
  const heat = new THREE.PointLight(HOT, 0, 6);
  heat.position.set(0, MOULD_Y + 0.6, 1);
  scene.add(heat);

  const s = {
    phase: "pour" as "pour" | "check" | "empty" | "won",
    /** How far the pot is tipped, 0..1. */
    tip: 0,
    /** How full the mould is, 0..1, and with what is still falling. */
    level: 0,
    coming: 0,
    low: LOW,
    high: HIGH,
    misses: 0,
  };
  const falling: { t: number; amount: number }[] = [];
  let want = 0;
  let grab: THREE.Vector3 | null = null;
  let rested = 0;
  let flow = 0;
  const pour = ctx.loop({ freq: 520, q: 0.9 });
  ctx.say("Drag down to pour.");

  function paint(time: number) {
    const y = (v: number) => PX - v * PX;
    g.fillStyle = "#071c18";
    g.fillRect(0, 0, PX, PX);
    // The green marks.
    g.fillStyle = "rgba(61,240,140,.3)";
    g.fillRect(0, y(s.high), PX, y(s.low) - y(s.high));
    if (s.level > 0.002) {
      const fill = g.createLinearGradient(0, y(s.level), 0, PX);
      fill.addColorStop(0, "#ffe9a8");
      fill.addColorStop(0.2, "#ffc04d");
      fill.addColorStop(1, "#e07a1c");
      g.fillStyle = fill;
      g.beginPath();
      g.moveTo(0, PX);
      const wave = flow > 0 ? 3 : 1;
      for (let x = 0; x <= PX; x += 8)
        g.lineTo(x, y(s.level) + Math.sin(x * 0.06 + time * 7) * wave);
      g.lineTo(PX, PX);
      g.fill();
    }
    g.fillStyle = "#3df08c";
    for (const v of [s.low, s.high]) g.fillRect(0, y(v) - 2, PX, 4);
    gauge.needsUpdate = true;
  }

  function judge() {
    if (s.level > s.high) {
      s.phase = "empty";
      s.misses++;
      sound.wrong();
      ctx.buzz([20, 30, 20]);
      ctx.say("Too much! Let go a little sooner.");
      ctx.miss();
      const from = s.level;
      ctx.after(0.7, () =>
        ctx.tween(
          0.7,
          (t) => (s.level = from * (1 - t)),
          () => {
            s.low = LOW - s.misses * WIDER;
            s.high = Math.min(0.97, HIGH + s.misses * WIDER);
            s.phase = "pour";
          },
        ),
      );
      return;
    }
    if (s.level < s.low) {
      ctx.say(s.level < 0.4 ? "Keep pouring." : "A little more, slowly.");
      return;
    }
    s.phase = "won";
    ctx.say("A perfect cast!");
    sound.clunk();
    ctx.buzz([20, 30, 50]);
    // It sets, and there is the pin.
    medal.position.set(0, MOULD_Y, -0.1);
    medal.scale.setScalar(MOULD_R * 0.6);
    ctx.after(0.35, () => {
      scene.add(medal);
      for (let i = 0; i < 3; i++)
        ctx.particles.emit(v3((i - 1) * 0.6, MOULD_Y + 0.8, 0.3), {
          count: 14,
          color: 0xffffff,
          speed: 1.6,
          size: 0.07,
          gravity: -2,
        });
      ctx.tween(
        0.45,
        (t) => medal.scale.setScalar(MOULD_R * (0.6 + 0.4 * t)),
        () => {
          inside.visible = false;
          present(ctx, v3(0, 0, 2), 1.4);
        },
      );
    });
  }

  return {
    state: s,
    down(p) {
      if (s.phase === "pour") grab = ctx.hit(p);
    },
    move(p) {
      const at = grab && ctx.hit(p);
      if (at && grab) want = clamp((grab.y - at.y) / FULL, 0, 1);
    },
    up() {
      grab = null;
      want = 0;
    },
    update(dt, time) {
      run(bulbs, time);
      if (s.phase !== "pour") want = 0;
      // Up again quicker than down: letting go stops it at once.
      s.tip += (want - s.tip) * (1 - Math.exp(-dt * (want > s.tip ? 6 : 16)));
      flow = s.phase === "pour" ? Math.max(0, (s.tip - RUNS) / (1 - RUNS)) : 0;
      pot.rotation.z = -s.tip * 1.25;
      if (flow > 0) falling.push({ t: FALL_S, amount: flow * RATE * dt });
      s.coming = 0;
      for (const f of falling) {
        f.t -= dt;
        if (f.t <= 0) s.level = Math.min(1, s.level + f.amount);
        else s.coming += f.amount;
      }
      while (falling[0] && falling[0].t <= 0) falling.shift();
      if (s.phase === "pour" && s.level >= 1) {
        falling.length = 0;
        judge();
      }
      // Judged once the pot is up and the last drop has landed.
      const still = s.phase === "pour" && !grab && !falling.length && s.level > 0.02;
      const before = rested;
      rested = still ? rested + dt : 0;
      if (before < 0.35 && rested >= 0.35) judge();

      const lip = LIP.clone().applyEuler(pot.rotation).add(POT);
      const top = lip.y;
      const bottom = MOULD_Y - MOULD_R + s.level * MOULD_R * 2;
      stream.visible = flow > 0.01;
      const w = 0.06 + flow * 0.2;
      stream.scale.set(w * (1 + Math.sin(time * 40) * 0.08), Math.max(0.1, top - bottom), 1);
      stream.position.set(lip.x + w / 2, (top + bottom) / 2, 0.05);
      if (flow > 0.01 && Math.sin(time * TAU * 6) > 0.4)
        ctx.particles.emit(v3(lip.x, bottom, 0.2), {
          count: 1,
          color: 0xffd98a,
          speed: 2.4,
          size: 0.05,
          life: 0.5,
        });
      pour.set(flow * 0.16);
      heat.intensity = s.phase === "won" ? 0 : s.level * 6 + flow * 8;
      paint(time);
    },
  };
};
