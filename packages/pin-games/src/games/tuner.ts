import * as THREE from "three";

import { clamp, mesh, painted, rand, TAU, v3 } from "../kit";
import { cabinet, frameMetal, gold, GREEN, label, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const [PW, PH] = [512, 384];
const ROWS = [-1.15, -2.1, -3.05];
const NAMES = ["HEIGHT", "WAVES", "SHIFT"];
const [LEFT, RIGHT] = [-0.55, 1.95];
/** How far off a fader still counts, as a part of its way. A little more over time. */
const CLOSE = 0.075;

/** Signal tuner: slide the three faders until your wave lies on the faint one. */
export const tuner: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "SIGNAL TUNER");
  const steel = frameMetal();
  const brass = gold();

  mesh(new THREE.BoxGeometry(4.6, 3.6, 0.2), steel, scene, 0, 1.9, -0.35);
  let g!: CanvasRenderingContext2D;
  const map = painted(PW, PH, (c) => (g = c));
  lit(new THREE.PlaneGeometry(4.3, 3.3), neon(0xffffff, { map }), scene, 0, 1.9, -0.22);

  const s = {
    /** Where the faders are, and where they should be, 0..1. */
    at: [0, 0, 0],
    goal: [0, 0, 0].map(() => rand(0.15, 0.85)),
    held: -1,
    won: false,
    spot: (i: number, v?: number) =>
      ctx.project(v3(LEFT + (RIGHT - LEFT) * (v ?? s.at[i]!), ROWS[i], 0)),
  };
  // Every fader starts well away from its place.
  s.at = s.goal.map((v) => (v > 0.5 ? rand(0.02, v - 0.35) : rand(v + 0.35, 0.98)));
  const rows = ROWS.map((y, i) => {
    label(NAMES[i]!, scene, 0.34, -1.6, y, -0.3);
    mesh(
      new THREE.BoxGeometry(RIGHT - LEFT + 0.3, 0.14, 0.12),
      steel,
      scene,
      (LEFT + RIGHT) / 2,
      y,
      -0.35,
    );
    const track = neon(GREEN);
    lit(
      new THREE.PlaneGeometry(RIGHT - LEFT + 0.1, 0.035),
      track,
      scene,
      (LEFT + RIGHT) / 2,
      y,
      -0.28,
    );
    const knob = new THREE.Group();
    scene.add(knob);
    mesh(new THREE.BoxGeometry(0.34, 0.62, 0.26), brass, knob, 0, 0, -0.1);
    const lamp = neon(0xeafff2);
    lit(new THREE.PlaneGeometry(0.06, 0.46), lamp, knob, 0, 0, 0.04);
    return { track, knob, lamp };
  });

  let clock = 0;
  const close = () => CLOSE + Math.min(0.05, clock * 0.0012);
  const right = (i: number) => Math.abs(s.at[i]! - s.goal[i]!) < close();
  let count = 0;
  let still = 0;
  const tone = ctx.loop({ freq: 300, osc: "triangle" });
  ctx.progress(0, 3);
  ctx.say("Start with the height.");

  function wave([height, waves, shift]: number[], color: string, width: number, glow: number) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.shadowColor = color;
    g.shadowBlur = glow;
    g.lineJoin = "round";
    g.beginPath();
    for (let x = 0; x <= PW; x += 4) {
      const y = Math.sin((x / PW) * TAU * (1 + waves! * 2.5) + shift! * Math.PI * 1.5);
      g.lineTo(x, PH / 2 - y * (0.18 + height! * 0.72) * (PH / 2 - 14));
    }
    g.stroke();
    g.shadowBlur = 0;
  }
  function paint() {
    g.fillStyle = "#04130f";
    g.fillRect(0, 0, PW, PH);
    g.strokeStyle = "rgba(61,240,140,.13)";
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 32; x < PW; x += 64) {
      g.moveTo(x, 0);
      g.lineTo(x, PH);
    }
    for (let y = 0; y <= PH; y += 48) {
      g.moveTo(0, y);
      g.lineTo(PW, y);
    }
    g.stroke();
    wave(s.goal, "rgba(255,201,77,.6)", 13, 0);
    wave(s.at, count === 3 ? "#ffffff" : "#3df08c", 5, 14);
    map.needsUpdate = true;
  }
  const drag = (p: { x: number; y: number }) => {
    const at = ctx.hit(p, 0);
    if (at) s.at[s.held] = clamp((at.x - LEFT) / (RIGHT - LEFT), 0, 1);
  };
  return {
    state: s,
    down(p) {
      const at = s.won ? null : ctx.hit(p, 0);
      if (!at || at.y > -0.5) return;
      s.held = ROWS.reduce(
        (best, y, i) => (Math.abs(at.y - y) < Math.abs(at.y - ROWS[best]!) ? i : best),
        0,
      );
      drag(p);
      sound.click();
    },
    move(p) {
      if (s.held >= 0) drag(p);
    },
    up() {
      s.held = -1;
    },
    update(dt, time) {
      run(bulbs, time);
      clock += dt;
      const now = s.won ? 3 : [0, 1, 2].filter(right).length;
      if (now !== count) {
        if (now > count) {
          sound.tick(1300 + now * 300, 0.2);
          ctx.buzz(14);
        }
        count = now;
        ctx.progress(now, 3);
        if (!s.won && now < 3) {
          const next = [0, 1, 2].find((i) => !right(i))!;
          ctx.say(["Now the height.", "Now the number of waves.", "Now shift it sideways."][next]!);
        }
      }
      rows.forEach(({ track, knob, lamp }, i) => {
        const ok = s.won || right(i);
        knob.position.set(LEFT + (RIGHT - LEFT) * s.at[i]!, ROWS[i]!, 0);
        track.color.setHex(ok ? 0xffc94d : 0x1f9e60);
        lamp.color.setHex(ok ? 0xffc94d : 0xeafff2);
      });
      tone.set(s.held >= 0 && !s.won ? 0.03 : 0);
      paint();
      still = count === 3 && !s.won ? still + dt : 0;
      if (still < 0.3) return;
      s.won = true;
      s.held = -1;
      s.at = [...s.goal];
      ctx.say("Signal found!");
      sound.clunk();
      ctx.buzz([20, 30, 50]);
      ctx.after(0.45, () => {
        medal.scale.setScalar(0.3);
        medal.position.set(0, 1.9, 0.1);
        scene.add(medal);
        present(ctx, v3(0, 0.6, 2), 1.4);
      });
    },
  };
};
