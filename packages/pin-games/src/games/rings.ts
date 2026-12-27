import * as THREE from "three";

import { COLOR, matte, mesh, metal, painted, rand, shortTurn, TAU, v3 } from "../kit";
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

/** The rings from the outside in: [outer, inner] radius. */
const RINGS = [
  [2.72, 2.14],
  [2.08, 1.5],
  [1.44, 0.98],
] as const;
/** Let go this near the top and the ring clicks in. */
const SNAP = 0.24;

/** Cipher rings: turn the rings until every gold bar points up. A ring takes those inside it along. */
export const rings: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 9.4, v3(0, 0.6, 0), 0, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const steel = frameMetal();
  const plate = painted(1024, 1024, (g) => {
    nightGreen(g, 1024, 1024, 512, 512);
    rays(g, 512, 512, 800);
  });
  mesh(
    new THREE.CircleGeometry(2.85, 96),
    new THREE.MeshStandardMaterial({ map: plate, roughness: 1, envMapIntensity: 0.4 }),
    scene,
    0,
    0,
    -0.3,
  );
  mesh(new THREE.CylinderGeometry(2.9, 2.9, 0.3, 96), steel, scene, 0, 0, -0.47).rotation.x =
    Math.PI / 2;
  mesh(new THREE.TorusGeometry(2.95, 0.18, 18, 120), steel, scene, 0, 0, -0.1);
  lit(new THREE.TorusGeometry(3.12, 0.04, 8, 140), neon(GREEN), scene);
  const bulbs = [
    ...bulbsAt(circle(30, 2.95, 0.1), scene),
    ...sign("CIPHER RINGS", scene, 4.7, 4.05, 0),
  ];
  // Where the bars have to end up.
  const arrow = new THREE.Shape([
    new THREE.Vector2(-0.24, 0.2),
    new THREE.Vector2(0.24, 0.2),
    new THREE.Vector2(0, -0.22),
  ]);
  const aim = lit(new THREE.ShapeGeometry(arrow), neon(0xffc94d), scene, 0, 3.1, 0.3);
  const beam = neon(0xffc94d, { transparent: true, opacity: 0.16, depthWrite: false });
  lit(new THREE.PlaneGeometry(0.4, 1.9), beam, scene, 0, 1.85, 0.36);

  medal.scale.setScalar(0.82);
  scene.add(medal);

  const s = {
    /** Each ring's turn; 0 = its bar is up. */
    turn: [0, 0, 0],
    /** Rings set, from the outside in. */
    set: 0,
    held: -1,
    won: false,
  };
  const parts = RINGS.map(([outer, inner], i) => {
    const g = new THREE.Group();
    scene.add(g);
    const shape = new THREE.Shape().absarc(0, 0, outer, 0, TAU, false);
    shape.holes.push(new THREE.Path().absarc(0, 0, inner, 0, TAU, true));
    const body = { depth: 0.16, bevelSize: 0.02, bevelThickness: 0.03, curveSegments: 72 };
    mesh(new THREE.ExtrudeGeometry(shape, body), metal([0x1d5a49, 0x1a4d44, 0x17413e][i]!, 0.4), g);
    const mid = (outer + inner) / 2;
    const line = neon(GREEN);
    lit(new THREE.TorusGeometry(outer - 0.05, 0.022, 6, 110), line, g, 0, 0, 0.2);
    lit(new THREE.TorusGeometry(inner + 0.05, 0.022, 6, 110), line, g, 0, 0, 0.2);
    // Studs to show it turning, and the one gold bar.
    const stud = new THREE.SphereGeometry(0.06, 12, 8);
    const count = 14 - i * 3;
    for (let k = 1; k < count; k++) {
      const a = Math.PI / 2 + (k * TAU) / count;
      mesh(stud, metal(COLOR.steel, 0.35), g, Math.cos(a) * mid, Math.sin(a) * mid, 0.19);
    }
    mesh(new THREE.BoxGeometry(0.3, outer - inner - 0.08, 0.14), gold(), g, 0, mid, 0.2);
    lit(new THREE.BoxGeometry(0.12, outer - inner - 0.2, 0.02), neon(0xffe2a0), g, 0, mid, 0.29);
    return { g, line };
  });
  // Every bar starts well away from the top, also after the ones outside it are set.
  let sum = 0;
  s.turn = s.turn.map(() => (sum += (Math.random() < 0.5 ? -1 : 1) * rand(1, 2.4)));

  /** Turns ring `i` and the ones inside it. */
  const turnBy = (i: number, by: number) => {
    for (let k = i; k < 3; k++) s.turn[k]! += by;
  };
  const say = () =>
    ctx.say(
      ["Start with the outer ring.", "Now the middle ring.", "Last one: the inner ring."][s.set]!,
    );
  ctx.progress(0, 3);
  say();

  let last = 0;
  let clicks = 0;
  const angle = (p: { x: number; y: number }) => {
    const at = ctx.hit(p, 0.2);
    return at && { a: Math.atan2(at.y, at.x), r: Math.hypot(at.x, at.y) };
  };
  function settle(i: number) {
    const off = shortTurn(s.turn[i]!);
    if (Math.abs(off) > SNAP) return;
    let done = 0;
    s.held = 3; // nothing can be grabbed while it clicks in
    ctx.tween(
      0.14,
      (t) => {
        turnBy(i, -off * (t - done));
        done = t;
      },
      () => {
        s.held = -1;
        s.turn[i] = 0;
        const before = s.set;
        while (s.set < 3 && Math.abs(shortTurn(s.turn[s.set]!)) < 0.02) {
          parts[s.set]!.line.color.setHex(0xffc94d);
          s.set++;
        }
        sound.clunk();
        ctx.buzz(s.set > before ? [20, 30, 40] : 15);
        if (s.set === before) {
          ctx.say(
            s.set === 0
              ? "Good. The outer ring will move it, though."
              : "Good. Set the one outside it too.",
          );
          return;
        }
        ctx.progress(s.set, 3);
        if (s.set < 3) return say();
        s.won = true;
        ctx.say("Unlocked!");
        ctx.shake(0.12);
        aim.visible = false;
        beam.opacity = 0;
        ctx.after(0.3, () => {
          parts.forEach(({ g }, k) =>
            ctx.tween(0.9, (t) => {
              g.rotation.z = (k % 2 ? 1 : -1) * t * t * 2.5;
              g.scale.setScalar(1 + t * 0.03);
            }),
          );
          present(ctx, v3(0, 0, 1.8), 1.4);
        });
      },
    );
  }

  return {
    state: s,
    down(p) {
      const at = s.won || s.held >= 0 ? null : angle(p);
      if (!at || at.r > 3.4) return;
      // The ring under the finger; one that is set already hands over to the next.
      const under = RINGS.findIndex(([, inner]) => at.r > inner - 0.03);
      s.held = Math.max(s.set, under < 0 ? 2 : under);
      last = at.a;
      sound.click();
    },
    move(p) {
      if (s.held < 0 || s.held > 2) return;
      const at = angle(p);
      if (!at || at.r < 0.25) return;
      const by = shortTurn(at.a - last);
      last = at.a;
      turnBy(s.held, by);
      clicks += Math.abs(by);
      if (clicks > 0.2) {
        clicks = 0;
        sound.tick(1800, 0.08);
        ctx.buzz(4);
      }
    },
    up() {
      if (s.held < 0 || s.held > 2) return;
      const i = s.held;
      s.held = -1;
      settle(i);
    },
    update(_dt, time) {
      run(bulbs, time);
      if (s.won) return;
      const beat = 0.5 + Math.sin(time * 5) * 0.5;
      aim.position.y = 3.1 + beat * 0.08;
      parts.forEach(({ g, line }, i) => {
        g.rotation.z = s.turn[i]!;
        if (i >= s.set) line.color.setHex(i === s.set || i === s.held ? 0xb6ffd6 : 0x1f9e60);
      });
      medal.rotation.y = Math.sin(time) * 0.15;
    },
  };
};
