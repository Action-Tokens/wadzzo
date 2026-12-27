import * as THREE from "three";

import { clamp, mesh, painted, TAU, v3 } from "../kit";
import { cabinet, frameMetal, gold, GREEN, label, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const NEEDED = 3;
const BELTS = [
  { y: 0.05, way: 1 },
  { y: -2.35, way: -1 },
];
const SIZE = 0.62;
const SPEED = 1.05;
const EVERY = 1.75;
/** What gives a copy away: another rim, another colour, or a piece out of it. */
const FAULTS = 3;

/** Spot the genuine: tap the pins that match the sample, and leave the copies on the belt. */
export const belt: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "SPOT THE GENUINE");
  const steel = frameMetal();
  const brass = gold();

  // The sample, in its own case.
  mesh(new THREE.BoxGeometry(2.1, 2.1, 0.15), steel, scene, 0, 2.6, -0.35);
  lit(new THREE.TorusGeometry(0.93, 0.035, 8, 64), neon(0xffc94d), scene, 0, 2.6, -0.2);
  label("SAMPLE", scene, 0.3, -1.75, 2.6, -0.3, "#ffc94d");
  medal.scale.setScalar(0.78);
  medal.position.set(0, 2.6, -0.1);
  scene.add(medal);

  const tread = painted(
    128,
    64,
    (g) => {
      g.fillStyle = "#0d211e";
      g.fillRect(0, 0, 128, 64);
      g.fillStyle = "#1d463d";
      for (let x = 0; x < 128; x += 32) g.fillRect(x, 0, 5, 64);
    },
    { repeat: 1 },
  );
  const treads = BELTS.map(({ y }) => {
    const map = tread.clone();
    map.repeat.set(5, 1);
    lit(new THREE.PlaneGeometry(4.75, 1.65), neon(0xffffff, { map }), scene, 0, y, -0.38);
    for (const side of [-1, 1]) {
      mesh(new THREE.BoxGeometry(4.75, 0.12, 0.25), brass, scene, 0, y + side * 0.88, -0.3);
      lit(new THREE.BoxGeometry(4.75, 0.03, 0.02), neon(GREEN), scene, 0, y + side * 0.88, -0.16);
    }
    return map;
  });

  type Item = { g: THREE.Group; real: boolean; belt: number; x: number; gone: boolean };
  const s = {
    items: [] as Item[],
    found: 0,
    won: false,
    /** Somewhere on the canvas to tap for a genuine one, or a copy, if one is in full view. */
    spot(real: boolean) {
      const o = s.items.find((i) => i.real === real && !i.gone && Math.abs(i.x) < 1.6);
      return o ? ctx.project(o.g.position) : null;
    },
  };
  function make(real: boolean) {
    const g = medal.clone();
    if (!real) {
      const fault = Math.floor(Math.random() * FAULTS);
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const old = o.material as THREE.MeshStandardMaterial;
        const picture = Boolean(old.map);
        if ((fault === 0 && !picture) || (fault === 1 && picture)) {
          o.material = old.clone();
          (o.material as THREE.MeshStandardMaterial).color.setHex(fault ? 0x5f8dff : 0xd0402c);
        }
      });
      if (fault === 2) {
        const a = Math.random() * TAU;
        const bite = lit(
          new THREE.CircleGeometry(0.42, 32),
          neon(0x0d211e),
          g,
          Math.cos(a) * 0.86,
          Math.sin(a) * 0.86,
          0.19,
        );
        bite.renderOrder = 1;
      }
    }
    return g;
  }
  let fakes = 0;
  function send(on: number, x: number) {
    // Never more than two copies in a row.
    const real = fakes >= 2 || Math.random() < 0.42;
    fakes = real ? 0 : fakes + 1;
    const g = make(real);
    scene.add(g);
    s.items.push({ g, real, belt: on, x, gone: false });
  }
  const wait = BELTS.map(() => EVERY);
  // Something to look at from the start.
  for (const [i, { way }] of BELTS.entries()) for (const x of [0.9, -0.95]) send(i, x * way);
  ctx.progress(0, NEEDED);
  ctx.say("Tap the ones that match the sample.");

  const motor = ctx.loop({ freq: 60, osc: "sawtooth" });
  function pick(o: Item) {
    o.gone = true;
    const from = o.g.position.clone();
    if (!o.real) {
      sound.wrong();
      ctx.buzz([15, 25, 15]);
      ctx.say("That's a copy! Look at the rim and the picture.");
      ctx.miss();
      ctx.tween(
        0.55,
        (t) => {
          o.g.position.set(from.x, from.y + t * 0.9 - t * t * 5, from.z + t);
          o.g.rotation.z = t * 3;
        },
        () => o.g.removeFromParent(),
      );
      return;
    }
    s.found++;
    ctx.progress(s.found, NEEDED);
    sound.clunk();
    ctx.buzz(20);
    ctx.particles.emit(from.clone().setZ(0.3), {
      count: 18,
      color: 0xffd98a,
      speed: 3,
      size: 0.05,
    });
    ctx.say(
      s.found === 1
        ? "Genuine! Two more."
        : s.found === 2
          ? "Genuine! One more."
          : "All three found!",
    );
    ctx.tween(
      0.4,
      (t) => {
        o.g.position.lerpVectors(from, v3(0, 2.6, 0.2), t);
        o.g.scale.setScalar(SIZE * (1 - t * 0.6));
      },
      () => o.g.removeFromParent(),
    );
    if (s.found < NEEDED) return;
    s.won = true;
    ctx.after(0.5, () => present(ctx, v3(0, 0.3, 2), 1.4));
  }
  return {
    state: s,
    down(p) {
      const at = s.won ? null : ctx.hit(p, -0.1);
      if (!at) return;
      const near = s.items
        .filter((o) => !o.gone && Math.hypot(o.x - at.x, BELTS[o.belt]!.y - at.y) < SIZE + 0.25)
        .sort((a, b) => Math.abs(a.x - at.x) - Math.abs(b.x - at.x))[0];
      if (near) pick(near);
    },
    update(dt, time) {
      run(bulbs, time);
      motor.set(s.won ? 0 : 0.018);
      const speed = s.won ? 0 : SPEED;
      BELTS.forEach(({ way }, i) => {
        treads[i]!.offset.x -= (way * speed * dt * 5) / 4.75;
        wait[i]! -= speed ? dt : 0;
        if (wait[i]! > 0) return;
        wait[i] = EVERY;
        send(i, -2.6 * way);
      });
      for (const o of s.items) {
        if (o.gone) continue;
        const { y, way } = BELTS[o.belt]!;
        o.x += way * speed * dt;
        // In at one side and out at the other, behind the frame.
        o.g.scale.setScalar(SIZE * clamp((2.55 - Math.abs(o.x)) / 0.7, 0.01, 1));
        o.g.position.set(o.x, y, -0.12);
        if (o.x * way > 2.6) {
          o.gone = true;
          o.g.removeFromParent();
        }
      }
      s.items = s.items.filter((o) => !o.gone);
      if (!s.won) medal.rotation.y = Math.sin(time * 1.2) * 0.2;
    },
  };
};
