import * as THREE from "three";

import { matte, mesh, metal, painted, TAU, v3 } from "../kit";
import { bulbsAt, circle, frameMetal, GREEN, lit, neon, nightGreen, run, sign } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const ROUNDS = [2, 3, 4];
/** Top right, top left, bottom left, bottom right. */
const PADS = [
  { color: 0x3df08c, note: 392 },
  { color: 0xffc94d, note: 494 },
  { color: 0x58b7ff, note: 587 },
  { color: 0xff7a66, note: 784 },
];

/** Tone lock: watch the pads light up, then play them back. Three rounds. */
export const tones: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.5, 9.2, v3(0, 0.6, 0), 0, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const steel = frameMetal();
  const plate = painted(512, 512, (g) => nightGreen(g, 512, 512, 256, 256));
  mesh(
    new THREE.CircleGeometry(2.8, 96),
    new THREE.MeshStandardMaterial({ map: plate, roughness: 1, envMapIntensity: 0.4 }),
    scene,
    0,
    0,
    -0.3,
  );
  mesh(new THREE.CylinderGeometry(2.85, 2.85, 0.3, 96), steel, scene, 0, 0, -0.47).rotation.x =
    Math.PI / 2;
  mesh(new THREE.TorusGeometry(2.88, 0.2, 18, 120), steel, scene, 0, 0, -0.1);
  lit(new THREE.TorusGeometry(3.07, 0.045, 8, 140), neon(GREEN), scene);
  const bulbs = [
    ...bulbsAt(circle(30, 2.88, 0.12), scene),
    ...sign("TONE LOCK", scene, 4.2, 3.9, 0),
  ];

  const pads = PADS.map(({ color }, i) => {
    const [from, to] = [(i * TAU) / 4 + 0.06, ((i + 1) * TAU) / 4 - 0.06];
    const shape = new THREE.Shape().absarc(0, 0, 2.55, from, to, false);
    shape.absarc(0, 0, 1.3, to, from, true);
    const g = new THREE.Group();
    scene.add(g);
    const body = { depth: 0.22, bevelSize: 0.04, bevelThickness: 0.05, curveSegments: 40 };
    const dark = new THREE.Color(color).multiplyScalar(0.12);
    mesh(
      new THREE.ExtrudeGeometry(shape, body),
      metal(dark.getHex(), 0.45, { metalness: 0.4 }),
      g,
      0,
      0,
      -0.15,
    );
    const light = neon(color, { transparent: true, opacity: 0.12 });
    lit(new THREE.ShapeGeometry(shape, 40), light, g, 0, 0, 0.14);
    return { g, light, glow: 0 };
  });
  mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.3, 64), steel, scene, 0, 0, -0.1).rotation.x =
    Math.PI / 2;
  const hub = neon(GREEN);
  lit(new THREE.TorusGeometry(1.15, 0.045, 8, 80), hub, scene, 0, 0, 0.08);
  medal.scale.setScalar(0.88);
  medal.position.z = 0.15;
  scene.add(medal);

  const s = {
    phase: "show" as "show" | "play" | "rest" | "won",
    round: 0,
    misses: 0,
    tune: [] as number[],
    /** How many of the tune the fan has played back. */
    played: 0,
    /** The middle of a pad on the canvas. */
    spot: (i: number) => {
      const a = ((i + 0.5) * TAU) / 4;
      return ctx.project(v3(Math.cos(a) * 1.92, Math.sin(a) * 1.92, 0.14));
    },
  };
  const play = (i: number) => {
    pads[i]!.glow = 1;
    sound.note(PADS[i]!.note);
  };

  /** Plays the tune to the fan. It slows down a little after every miss. */
  function show() {
    s.phase = "show";
    s.played = 0;
    ctx.say("Watch and listen.");
    const step = 0.52 + Math.min(0.24, s.misses * 0.08);
    s.tune.forEach((pad, i) => ctx.after(0.5 + i * step, () => play(pad)));
    ctx.after(0.5 + s.tune.length * step, () => {
      s.phase = "play";
      ctx.say("Your turn. Play it back.");
      ctx.buzz(12);
    });
  }
  function next() {
    // Never the same pad twice in a row: two flashes of one pad are easy to miscount.
    s.tune = [];
    while (s.tune.length < ROUNDS[s.round]!) {
      const pad = Math.floor(Math.random() * 4);
      if (pad !== s.tune.at(-1)) s.tune.push(pad);
    }
    show();
  }
  ctx.progress(0, ROUNDS.length);
  next();

  function press(i: number) {
    if (i !== s.tune[s.played]) {
      s.misses++;
      s.phase = "rest";
      pads[i]!.glow = 0.5;
      sound.wrong();
      ctx.buzz([15, 30, 15]);
      ctx.say("Not that one. Listen again.");
      ctx.miss();
      ctx.after(0.9, show);
      return;
    }
    play(i);
    ctx.buzz(15);
    if (++s.played < s.tune.length) return;
    s.round++;
    ctx.progress(s.round, ROUNDS.length);
    if (s.round < ROUNDS.length) {
      s.phase = "rest";
      ctx.say(s.round === 1 ? "Yes! One note more." : "Yes! Last round.");
      ctx.after(0.75, next);
      return;
    }
    s.phase = "won";
    ctx.say("It's open!");
    ctx.buzz([20, 30, 50]);
    ctx.after(0.5, () => {
      pads.forEach((_, i) => ctx.after(i * 0.08, () => (pads[i]!.glow = 1)));
      present(ctx, v3(0, 0, 1.8), 1.4);
    });
  }

  return {
    state: s,
    down(p) {
      if (s.phase !== "play") return;
      const at = ctx.hit(p, 0.1);
      const r = at ? Math.hypot(at.x, at.y) : 0;
      if (!at || r < 1.1 || r > 2.95) return;
      press(Math.floor(((Math.atan2(at.y, at.x) + TAU) % TAU) / (TAU / 4)) % 4);
    },
    update(dt, time) {
      run(bulbs, time);
      const beat = s.phase === "play" ? 0.5 + Math.sin(time * 5) * 0.5 : 0;
      hub.color.setHex(s.phase === "play" ? 0xffffff : GREEN);
      for (const pad of pads) {
        pad.glow = Math.max(0, pad.glow - dt * 2.6);
        pad.light.opacity = 0.1 + beat * 0.12 + pad.glow * 0.78;
        pad.g.position.z = -pad.glow * 0.08;
      }
      if (s.phase !== "won") medal.rotation.y = Math.sin(time * 1.1) * 0.2;
    },
  };
};
