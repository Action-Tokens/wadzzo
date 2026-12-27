import * as THREE from "three";

import { clamp, cord, ease, mesh, metal, stretch, v3 } from "../kit";
import { bulbsAt, cabinet, frameMetal, gold, GREEN, label, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const MASSES = [1, 2, 3, 5, 8];
const HINGE = v3(0, 2.75, 0.1);
const ARM = 1.45;
const DROP = 2.1;
const SHELF_Y = -3.05;

/** Assay scale: put weights in the other pan until it weighs the same as the pin. */
export const balance: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "ASSAY SCALE");
  const steel = frameMetal();
  const brass = gold();

  mesh(new THREE.BoxGeometry(0.2, 4.7, 0.2), steel, scene, 0, 0.5, -0.25);
  const beam = new THREE.Group();
  beam.position.copy(HINGE);
  scene.add(beam);
  mesh(new THREE.BoxGeometry(ARM * 2 + 0.2, 0.14, 0.2), brass, beam);
  mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.4, 28), steel, beam).rotation.x = Math.PI / 2;
  const jewel = neon(GREEN);
  lit(new THREE.CircleGeometry(0.11, 24), jewel, beam, 0, 0, 0.21);
  // The pointer, and the marks it has to stand between.
  mesh(new THREE.BoxGeometry(0.06, 1.2, 0.06), brass, beam, 0, -0.65, 0.12);
  for (const x of [-0.13, 0.13])
    lit(new THREE.BoxGeometry(0.03, 0.3, 0.02), neon(GREEN), scene, x, HINGE.y - 1.35, 0.1);

  const chain = metal(0xe6e9ec, 0.35);
  const pans = [-1, 1].map((side) => {
    const g = new THREE.Group();
    scene.add(g);
    mesh(new THREE.CylinderGeometry(0.85, 0.6, 0.16, 48), brass, g, 0, -0.1, 0).scale.z = 0.5;
    const cords = [-0.75, 0.75].map((x) => ({ x, m: cord(0.018, chain, scene) }));
    return { side, g, cords };
  });
  medal.scale.setScalar(0.62);
  medal.position.set(0, 0.62, 0);
  pans[0]!.g.add(medal);

  // The weights on their shelf.
  mesh(new THREE.BoxGeometry(4.7, 0.16, 0.6), steel, scene, 0, SHELF_Y - 0.1, 0.05);
  lit(new THREE.BoxGeometry(4.7, 0.04, 0.02), neon(GREEN), scene, 0, SHELF_Y - 0.06, 0.36);
  const weights = MASSES.map((mass, i) => {
    const r = 0.27 + mass * 0.013;
    const h = 0.42 + mass * 0.035;
    const g = new THREE.Group();
    mesh(new THREE.CylinderGeometry(r, r + 0.04, h, 32), metal(0xc9a25a, 0.35), g, 0, h / 2, 0);
    mesh(new THREE.SphereGeometry(0.1, 16, 12), steel, g, 0, h + 0.06, 0);
    label(String(mass), g, 0.4, 0, h / 2, r + 0.06, "#10261f");
    const home = v3((i - 2) * 0.92, SHELF_Y, 0.1);
    g.position.copy(home);
    scene.add(g);
    return { mass, g, home, on: false, moving: false };
  });
  bulbs.push(
    ...bulbsAt(
      [-2, -1, 0, 1, 2].map((x) => v3(x * 0.92, SHELF_Y - 0.4, 0.1)),
      scene,
      0.04,
    ),
  );

  // Two or three of the weights together weigh as much as the pin.
  const mix = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5).slice(0, Math.random() < 0.5 ? 2 : 3);
  const s = {
    pin: mix.reduce((sum, i) => sum + MASSES[i]!, 0),
    /** Weights that do it (for the automated checks). */
    answer: mix,
    on: MASSES.map(() => false),
    tilt: 0.3,
    won: false,
    spot: (i: number) => {
      const w = weights[i]!;
      const at = w.g.getWorldPosition(v3());
      return ctx.project(at.setY(at.y + 0.25));
    },
  };
  const total = () => weights.reduce((sum, w) => sum + (w.on ? w.mass : 0), 0);
  let still = 0;
  let speed = 0;
  ctx.say("Tap a weight to put it in the pan.");

  function toggle(i: number) {
    const w = weights[i]!;
    w.moving = true;
    w.on = s.on[i] = !w.on;
    sound.click();
    const pan = pans[1]!.g;
    (w.on ? pan : scene).attach(w.g);
    // Side by side in the pan, in the order of the shelf.
    const inPan = weights.filter((o) => o.on);
    inPan.forEach((o, k) => {
      const from = o.g.position.clone();
      const to = v3(
        (k - (inPan.length - 1) / 2) * Math.min(0.5, 1.3 / inPan.length),
        0,
        k % 2 ? 0.12 : -0.05,
      );
      ctx.tween(0.32, (t) => {
        o.g.position.lerpVectors(from, to, ease.inOut(t));
        if (o === w) o.g.position.y += Math.sin(t * Math.PI) * 0.7;
      });
    });
    if (!w.on) {
      const from = w.g.position.clone();
      ctx.tween(0.32, (t) => {
        w.g.position.lerpVectors(from, w.home, ease.inOut(t));
        w.g.position.y += Math.sin(t * Math.PI) * 0.5;
      });
    }
    ctx.after(0.34, () => {
      w.moving = false;
      sound.thud();
      ctx.buzz(12);
      const off = total() - s.pin;
      if (off) ctx.say(off > 0 ? "Too heavy. Take something off." : "Still too light.");
      else ctx.say("Wait for it…");
    });
  }

  return {
    state: s,
    down(p) {
      if (s.won || weights.some((w) => w.moving)) return;
      const far = weights.map((_, i) => {
        const at = s.spot(i);
        return Math.hypot(at.x - p.x, at.y - p.y);
      });
      const i = far.indexOf(Math.min(...far));
      const [a, b] = [ctx.project(v3()), ctx.project(v3(0.62))];
      if (far[i]! < Math.hypot(a.x - b.x, a.y - b.y)) toggle(i);
    },
    update(dt, time) {
      run(bulbs, time);
      const off = total() - s.pin;
      const want = clamp(-off * 0.05 - Math.sign(off) * 0.05, -0.3, 0.3);
      speed = (speed + (want - s.tilt) * 40 * dt) * Math.exp(-dt * 5);
      s.tilt += speed * dt;
      beam.rotation.z = s.tilt;
      jewel.color.setHex(off ? 0xffc94d : GREEN);
      for (const { side, g, cords } of pans) {
        const end = v3(Math.cos(s.tilt) * ARM * side, Math.sin(s.tilt) * ARM * side).add(HINGE);
        g.position.set(end.x, end.y - DROP, 0.1);
        for (const { x, m } of cords) stretch(m, end, v3(end.x + x, end.y - DROP, 0.1));
      }
      if (s.won) return;
      medal.rotation.y = Math.sin(time * 1.3) * 0.2;
      const level =
        !off && !weights.some((w) => w.moving) && Math.abs(s.tilt) < 0.02 && Math.abs(speed) < 0.05;
      still = level ? still + dt : 0;
      if (still > 0.25) {
        s.won = true;
        ctx.say("Exactly the same!");
        sound.clunk();
        ctx.buzz([20, 30, 50]);
        ctx.after(0.35, () => {
          scene.attach(medal);
          present(ctx, v3(0, 0.3, 2), 1.4);
        });
      }
    },
  };
};
