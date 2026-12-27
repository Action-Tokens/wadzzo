import * as THREE from "three";

import { clamp, ease, mesh, metal, rand, v3 } from "../kit";
import { cabinet, frameMetal, gold, GREEN, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const XS = [-1.65, -0.55, 0.55, 1.65];
const LINE = 1.55;
const TALL = 1.7;
/** How far off the line still sets. A little more with every miss. */
const CLOSE = 0.2;
const CLOSE_PER_MISS = 0.05;

/** Lock pick: only the bolt that shakes will set. Lift it to the gold line and let go. */
export const lockpick: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "LOCK PICK");
  const steel = frameMetal();
  const brass = gold();

  const slot = neon(0x04110f);
  const rows = XS.map((x) => {
    lit(new THREE.PlaneGeometry(0.8, 4.9), slot, scene, x, 0.25, -0.4);
    for (const side of [-1, 1])
      mesh(new THREE.BoxGeometry(0.07, 4.9, 0.2), steel, scene, x + side * 0.43, 0.25, -0.3);
    const bolt = new THREE.Group();
    scene.add(bolt);
    // The bolt's top is the group's origin.
    mesh(new THREE.BoxGeometry(0.66, TALL, 0.32), metal(0xc9a25a, 0.32), bolt, 0, -TALL / 2, -0.12);
    const band = neon(GREEN);
    lit(new THREE.BoxGeometry(0.66, 0.07, 0.02), band, bolt, 0, -0.06, 0.05);
    for (const y of [-0.75, -0.95, -1.15])
      lit(new THREE.BoxGeometry(0.4, 0.05, 0.02), neon(0x7a5c26), bolt, 0, y, 0.05);
    const spring = Array.from({ length: 6 }, () => {
      const c = mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 28), steel, scene, x, 0, -0.15);
      c.rotation.x = 1.25;
      return c;
    });
    return { x, bolt, band, spring, rest: rand(-0.7, 0.1) };
  });
  const lineMat = neon(0xffc94d);
  lit(new THREE.PlaneGeometry(4.75, 0.07), lineMat, scene, 0, LINE, 0.08);
  // The pin behind the lock, at the bottom.
  mesh(new THREE.TorusGeometry(0.62, 0.07, 12, 60), brass, scene, 0, -3.1, -0.1);
  medal.scale.setScalar(0.56);
  medal.position.set(0, -3.1, -0.1);
  scene.add(medal);

  const s = {
    /** The bolts in the order they set. */
    order: [0, 1, 2, 3].sort(() => Math.random() - 0.5),
    done: 0,
    held: -1,
    /** The height of each bolt's top. */
    y: rows.map((r) => r.rest),
    line: LINE,
    misses: 0,
    busy: false,
    won: false,
    spot: (i: number, y?: number) => ctx.project(v3(XS[i], (y ?? s.y[i]!) - 0.6, 0)),
  };
  const close = () => CLOSE + s.misses * CLOSE_PER_MISS;
  const stiff = () => (s.done < 4 ? s.order[s.done]! : -1);
  const isSet = (i: number) => s.order.indexOf(i) < s.done;
  let from = 0;
  let start = 0;
  let near = false;
  ctx.progress(0, 4);
  ctx.say("One bolt is shaking. Find it.");

  function fall(i: number) {
    const y = s.y[i]!;
    s.busy = true;
    ctx.tween(
      0.28,
      (t) => (s.y[i] = y + (rows[i]!.rest - y) * ease.out(t)),
      () => (s.busy = false),
    );
  }
  function wrong(i: number, text: string) {
    s.misses++;
    sound.wrong();
    ctx.buzz([15, 25, 15]);
    ctx.say(text);
    ctx.miss();
    fall(i);
  }
  return {
    state: s,
    down(p) {
      const at = s.busy || s.won ? null : ctx.hit(p, 0);
      if (!at) return;
      const i = XS.findIndex((x) => Math.abs(at.x - x) < 0.55);
      if (i < 0 || isSet(i) || at.y < -2.4 || at.y > 3) return;
      s.held = i;
      from = at.y;
      start = s.y[i]!;
      sound.click();
      if (i === stiff()) ctx.buzz([8, 20, 8, 20, 8]);
    },
    move(p) {
      const at = s.held < 0 ? null : ctx.hit(p, 0);
      if (!at) return;
      s.y[s.held] = clamp(start + at.y - from, rows[s.held]!.rest, 2.6);
      const now = Math.abs(s.y[s.held]! - LINE) < close();
      if (now && !near) {
        sound.tick(1700, 0.14);
        ctx.buzz(10);
      }
      near = now;
    },
    up() {
      const i = s.held;
      if (i < 0) return;
      s.held = -1;
      near = false;
      const off = s.y[i]! - LINE;
      // Hardly lifted: that was only a feel.
      if (s.y[i]! - rows[i]!.rest < 0.35) return fall(i);
      if (i !== stiff()) return wrong(i, "That one is loose. Find the one that shakes.");
      if (Math.abs(off) > close())
        return wrong(
          i,
          off > 0 ? "Too high. Stop at the gold line." : "Not high enough. Up to the gold line.",
        );
      s.y[i] = LINE;
      s.done++;
      rows[i]!.band.color.setHex(0xffc94d);
      ctx.progress(s.done, 4);
      sound.clunk();
      ctx.buzz([20, 30, 40]);
      ctx.particles.emit(v3(XS[i], LINE, 0.2), {
        count: 16,
        color: 0xffd98a,
        speed: 2.5,
        size: 0.05,
      });
      if (s.done < 4)
        return ctx.say(s.done === 3 ? "Last bolt!" : "It set! Now another one shakes.");
      s.won = true;
      ctx.say("The lock is open!");
      ctx.after(0.45, () => present(ctx, v3(0, 0.3, 2), 1.4));
    },
    update(_dt, time) {
      run(bulbs, time);
      lineMat.color.setHex(near ? 0xffffff : 0xffc94d);
      rows.forEach(({ x, bolt, spring }, i) => {
        const shakes = i === stiff() && !s.won;
        // It shakes in short bursts, clearly but not all the time.
        const on = shakes && (s.held === i || Math.sin(time * 3) > -0.3) ? 1 : 0;
        bolt.position.set(
          x + Math.sin(time * 46) * 0.035 * on,
          s.y[i]! + Math.sin(time * 38) * 0.015 * on,
          0,
        );
        const [low, high] = [-2.2, s.y[i]! - TALL];
        spring.forEach((c, k) => (c.position.y = low + ((high - low) * (k + 0.5)) / spring.length));
      });
      if (!s.won) medal.rotation.y = Math.sin(time * 1.3) * 0.25;
    },
  };
};
