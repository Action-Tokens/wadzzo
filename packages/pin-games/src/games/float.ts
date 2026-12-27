import * as THREE from "three";

import { clamp, mesh, painted, v3 } from "../kit";
import { cabinet, gold, GREEN, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const LOW = -2.9;
const TOP = 2.9;
const FLOOR = -3.95;
const SIZE = 0.62;
/** Seconds in the band to win. Outside it, what was gained drains away slowly. */
const NEEDED = 3.2;
const LAMPS = 5;

/** Float tank: hold to fill, let go to drain, and keep the pin inside the moving gold band. */
export const float: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "FLOAT TANK");
  const brass = gold();

  // The water: a body with a bright top, painted in stripes that drift.
  const ripple = painted(
    128,
    128,
    (g) => {
      g.fillStyle = "#1a8f86";
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = "rgba(180,255,240,.16)";
      for (let i = 0; i < 7; i++) g.fillRect((i * 37) % 100, i * 18, 46, 3);
    },
    { repeat: 2 },
  );
  const water = lit(
    new THREE.PlaneGeometry(4.7, 1),
    neon(0xffffff, { map: ripple, transparent: true, opacity: 0.62, depthWrite: false }),
    scene,
    0,
    0,
    0.22,
  );
  const top = lit(new THREE.PlaneGeometry(4.7, 0.07), neon(0xb9fff0), scene, 0, 0, 0.23);

  const band = new THREE.Group();
  scene.add(band);
  const bandMat = neon(0xffc94d, { transparent: true, opacity: 0.2, depthWrite: false });
  const fill = lit(new THREE.PlaneGeometry(4.7, 1), bandMat, band, 0, 0, -0.3);
  const edges = [-1, 1].map((side) => {
    const m = mesh(new THREE.BoxGeometry(4.7, 0.09, 0.14), brass, band, 0, 0, -0.25);
    return { side, m };
  });
  medal.scale.setScalar(SIZE);
  scene.add(medal);
  const ringMat = neon(GREEN);
  const ring = lit(new THREE.TorusGeometry(SIZE + 0.12, 0.035, 8, 56), ringMat, scene);

  const s = {
    y: -2,
    v: 0,
    held: false,
    band: 0,
    half: 0.8,
    got: 0,
    won: false,
  };
  const flow = ctx.loop({ freq: 380, q: 0.6 });
  let clock = 0;
  let lamps = 0;
  ctx.progress(0, LAMPS);
  ctx.say("Hold to fill the tank.");
  return {
    state: s,
    down() {
      s.held = true;
    },
    up() {
      s.held = false;
    },
    update(dt, time) {
      run(bulbs, time);
      flow.set(s.held && !s.won ? 0.1 : 0);
      if (!s.won) {
        clock += dt;
        s.v = (s.v + (s.held ? 7 : -6) * dt) * Math.exp(-dt * 2.2);
        s.y += s.v * dt;
        if (s.y < LOW || s.y > TOP) {
          s.y = clamp(s.y, LOW, TOP);
          s.v = 0;
        }
        s.band = Math.sin(clock * 0.55) * 1.4;
        // It gets easier the longer it takes.
        s.half = Math.min(1.25, 0.8 + clock * 0.012);
        const inside = Math.abs(s.y - s.band) < s.half;
        s.got = clamp(s.got + (inside ? dt / NEEDED : -dt * 0.12), 0, 1);
        bandMat.opacity = inside ? 0.42 : 0.18;
        ringMat.color.setHex(inside ? 0xffe2a0 : GREEN);
        const on = Math.floor(s.got * LAMPS + 1e-6);
        if (on !== lamps) {
          if (on > lamps) {
            sound.tick(1200 + on * 200, 0.2);
            ctx.buzz(10);
          }
          lamps = on;
          ctx.progress(on, LAMPS);
          if (on === 1) ctx.say("That's it. Follow the band.");
          if (on === 4) ctx.say("Almost!");
        }
        if (s.got >= 1) {
          s.won = true;
          ctx.say("Up it comes!");
          sound.clunk();
          ctx.buzz([20, 30, 50]);
          ring.visible = false;
          ctx.after(0.3, () => present(ctx, v3(0, 0.3, 2), 1.4));
        } else {
          medal.position.set(0, s.y, -0.12);
          medal.rotation.set(0, Math.sin(time * 1.6) * 0.25, clamp(-s.v * 0.06, -0.2, 0.2));
        }
      }
      ring.position.set(0, s.y, -0.12);
      const level = s.y - 0.15 + Math.sin(time * 3) * 0.04;
      water.scale.y = level - FLOOR;
      water.position.y = (level + FLOOR) / 2;
      top.position.y = level;
      ripple.offset.x = time * 0.06;
      band.position.y = s.band;
      fill.scale.y = s.half * 2;
      for (const { side, m } of edges) m.position.y = side * s.half;
      if (Math.sin(time * 9) > 0.96)
        ctx.particles.emit(v3(Math.sin(time * 77) * 2, FLOOR + 0.3, 0.1), {
          count: 1,
          color: 0xcffff4,
          speed: 0.6,
          size: 0.06,
          life: 1.4,
          gravity: -3,
        });
    },
  };
};
