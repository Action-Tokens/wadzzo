import * as THREE from "three";

import { ease, mesh, metal, v3 } from "../kit";
import { circle, bulbsAt, frameMetal, gold, GREEN, lit, neon, run, sign } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const GAP = 1.95;
const R = 0.86;
const UP = 1.75;
const PIN_Y = 0.62;
/** Swaps in the first round. Every miss makes the next one shorter and slower. */
const SWAPS = 6;
const COOL = new THREE.Color(GREEN);

/** Three domes: watch which dome the pin goes under, follow it, and tap it. */
export const domes: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(7, 6.6, v3(0, 0, 0), 14, 30);
  const steel = frameMetal();
  const brass = gold();

  // The stage.
  mesh(new THREE.CylinderGeometry(3.15, 3.3, 0.35, 96), steel, scene, 0, -0.2, 0).scale.z = 0.62;
  const rim = lit(new THREE.TorusGeometry(3.17, 0.04, 8, 140), neon(GREEN), scene, 0, -0.03, 0);
  rim.rotation.x = Math.PI / 2;
  rim.scale.y = 0.62;
  mesh(new THREE.CylinderGeometry(3, 3, 0.04, 96), metal(0x0e4a3a, 0.7), scene, 0, 0, 0).scale.z =
    0.6;
  const bulbs = sign("THREE DOMES", scene, 4.4, -1.35, 1.3);

  const shell = metal(0x14604a, 0.25, { side: THREE.DoubleSide });
  const lamps: THREE.MeshBasicMaterial[] = [];
  const all = [0, 1, 2].map((i) => {
    const g = new THREE.Group();
    g.position.x = (i - 1) * GAP;
    scene.add(g);
    mesh(new THREE.CylinderGeometry(R, R, 0.5, 56, 1, true), shell, g, 0, 0.27, 0);
    mesh(new THREE.SphereGeometry(R, 56, 24, 0, Math.PI * 2, 0, Math.PI / 2), shell, g, 0, 0.52, 0);
    const foot = mesh(new THREE.TorusGeometry(R + 0.02, 0.07, 12, 64), brass, g, 0, 0.07, 0);
    foot.rotation.x = Math.PI / 2;
    const lamp = neon(GREEN);
    lamps.push(lamp);
    lit(new THREE.TorusGeometry(R + 0.02, 0.035, 8, 64), lamp, g, 0, 0.52, 0).rotation.x =
      Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.14, 20, 14), brass, g, 0, 1.46, 0);
    // The same little lamps on each, so nothing tells them apart.
    bulbsAt(
      circle(8, R + 0.03).map((p) => v3(p.x, 0.3, p.y)),
      g,
      0.035,
    );
    return g;
  });
  medal.scale.setScalar(0.56);
  scene.add(medal);

  const s = {
    phase: "show" as "show" | "mix" | "pick" | "open" | "won",
    under: 0,
    misses: 0,
    swaps: 0,
    /** The middle of the right dome, and of a wrong one, on the canvas. */
    spot: () => ctx.project(all[s.under]!.position.clone().add(v3(0, 0.6, R * 0.6))),
    wrong: () => ctx.project(all[(s.under + 1) % 3]!.position.clone().add(v3(0, 0.6, R * 0.6))),
  };
  const lift = (g: THREE.Group, seconds: number, up: boolean, then?: () => void) => {
    const from = g.position.y;
    ctx.tween(seconds, (t) => (g.position.y = from + ((up ? UP : 0) - from) * ease.inOut(t)), then);
  };

  function show() {
    s.phase = "show";
    s.under = Math.floor(Math.random() * 3);
    s.swaps = Math.max(3, SWAPS - s.misses);
    const home = all[s.under]!;
    ctx.say("Watch the pin.");
    lift(home, 0.45, true);
    medal.position.set(home.position.x, PIN_Y, 0);
    medal.rotation.y = 0;
    medal.visible = true;
    ctx.after(1.5, () =>
      lift(home, 0.35, false, () => {
        medal.visible = false;
        sound.clunk();
        ctx.buzz(15);
        s.phase = "mix";
        ctx.after(0.3, mix);
      }),
    );
  }
  function mix() {
    if (s.swaps-- <= 0) {
      s.phase = "pick";
      ctx.say("Where is it? Tap the dome.");
      ctx.buzz(12);
      return;
    }
    const i = Math.floor(Math.random() * 3);
    const [a, b] = [all[i]!, all[(i + 1 + Math.floor(Math.random() * 2)) % 3]!];
    const [ax, bx] = [a.position.x, b.position.x];
    sound.whoosh();
    ctx.tween(
      0.5 + Math.min(0.24, s.misses * 0.08),
      (t) => {
        const k = ease.inOut(t);
        const out = Math.sin(t * Math.PI);
        a.position.set(ax + (bx - ax) * k, 0, out * 0.95);
        b.position.set(bx + (ax - bx) * k, 0, -out * 0.95);
      },
      () => ctx.after(0.06, mix),
    );
  }
  function pick(i: number) {
    s.phase = "open";
    sound.click();
    const right = all[s.under]!;
    const right_ = i === s.under;
    medal.position.set(right.position.x, PIN_Y, 0);
    medal.visible = true;
    lift(all[i]!, 0.4, true);
    if (right_) {
      s.phase = "won";
      ctx.say("Sharp eyes!");
      ctx.buzz([20, 30, 40]);
      ctx.after(0.55, () => present(ctx, v3(0, 0.9, 2.2), 1.25));
      return;
    }
    s.misses++;
    ctx.after(0.45, () => {
      sound.wrong();
      ctx.say("Empty! It was over here.");
      lift(right, 0.35, true);
      ctx.miss();
    });
    ctx.after(1.7, () => {
      lift(all[i]!, 0.3, false);
      lift(right, 0.3, false, show);
    });
  }
  show();

  return {
    state: s,
    down(p) {
      if (s.phase !== "pick") return;
      // The dome nearest the finger, as it is seen on the screen.
      const far = all.map((g) => {
        const c = ctx.project(g.position.clone().add(v3(0, 0.6, 0)));
        return Math.hypot(c.x - p.x, c.y - p.y);
      });
      const i = far.indexOf(Math.min(...far));
      const middle = all[i]!.position.clone().add(v3(0, 0.6, 0));
      const side = middle.clone().add(v3(R * 1.35, 0, 0));
      const [c, e] = [ctx.project(middle), ctx.project(side)];
      if (far[i]! < Math.hypot(c.x - e.x, c.y - e.y)) pick(i);
    },
    update(_dt, time) {
      run(bulbs, time);
      const beat = s.phase === "pick" ? 0.5 + Math.sin(time * 6) * 0.5 : 0;
      for (const lamp of lamps) lamp.color.copy(COOL).lerp(WHITE, beat * 0.8);
    },
  };
};
const WHITE = new THREE.Color(0xffffff);
