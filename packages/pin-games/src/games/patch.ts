import * as THREE from "three";

import { ease, mesh, metal, v3 } from "../kit";
import { frameMetal, gold, GREEN, label, lit, neon, run, tray } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const SIZE = 4.4;
const ROWS = [1.6, 0.53, -0.53, -1.6];
const COLORS = [0x3df08c, 0xffc94d, 0x58b7ff, 0xff7a66];
const REST_X = -0.75;
const PLUG = 1.55;

/** Patch panel: every cable goes to the socket that makes five with it. */
export const patch: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(5.6, 8, v3(0, 0.7, 0), 4, 30);
  const bulbs = tray(scene, SIZE, "PATCH PANEL");
  const steel = frameMetal();
  const brass = gold();

  const mixed = [1, 2, 3, 4].sort(() => Math.random() - 0.5);
  const block = new THREE.BoxGeometry(0.72, 0.78, 0.2);
  const dot = new THREE.SphereGeometry(0.075, 14, 10);
  const lamps = ROWS.map((y, i) => {
    mesh(block, steel, scene, 1.72, y, -0.2);
    const lamp = neon(0xffc94d);
    lit(new THREE.TorusGeometry(0.17, 0.035, 8, 36), lamp, scene, PLUG - 0.35, y, -0.12);
    lit(new THREE.CircleGeometry(0.14, 28), neon(0x010403), scene, PLUG - 0.35, y, -0.13);
    // As many dots as the socket is worth.
    const n = mixed[i]!;
    const spots = {
      1: [[0, 0]],
      2: [
        [-1, 1],
        [1, -1],
      ],
      3: [
        [-1, 1],
        [0, 0],
        [1, -1],
      ],
      4: [
        [-1, 1],
        [1, 1],
        [-1, -1],
        [1, -1],
      ],
    }[n]!;
    for (const [dx, dy] of spots)
      lit(dot, neon(0xeafff2), scene, 1.82 + dx! * 0.14, y + dy! * 0.18, -0.08);
    return lamp;
  });
  const cables = ROWS.map((y, i) => {
    mesh(block, steel, scene, -1.82, y, -0.2);
    label(String(i + 1), scene, 0.6, -1.86, y, -0.08);
    const plug = new THREE.Group();
    scene.add(plug);
    mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.36, 24),
      metal(COLORS[i]!, 0.4, { metalness: 0.4 }),
      plug,
    ).rotation.z = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 16), brass, plug, 0.28, 0, 0).rotation.z =
      Math.PI / 2;
    const wire = lit(new THREE.BufferGeometry(), neon(COLORS[i]!), scene);
    const o = { y, plug, wire, done: false, to: v3(REST_X, y, 0.1) };
    lay(o);
    return o;
  });
  type Cable = { y: number; plug: THREE.Group; wire: THREE.Mesh; to: THREE.Vector3 };
  /** Lays the cable from its block to the plug, hanging a little. */
  function lay({ y, plug, wire, to }: Cable) {
    plug.position.copy(to);
    const end = to.clone().setX(to.x - 0.18);
    const start = v3(-1.5, y, 0);
    const sag = Math.min(0.5, start.distanceTo(end) * 0.16);
    const curve = new THREE.CatmullRomCurve3([
      start,
      start
        .clone()
        .lerp(end, 0.3)
        .add(v3(0, -sag * 0.8, 0.1)),
      start
        .clone()
        .lerp(end, 0.7)
        .add(v3(0, -sag * 0.8, 0.1)),
      end,
    ]);
    wire.geometry.dispose();
    wire.geometry = new THREE.TubeGeometry(curve, 24, 0.055, 8);
  }

  const s = {
    held: -1,
    done: 0,
    won: false,
    /** The socket for each cable, by row. */
    answer: [1, 2, 3, 4].map((n) => mixed.indexOf(5 - n)),
    spot: (i: number) => ctx.project(cables[i]!.to),
    socket: (i: number) => ctx.project(v3(PLUG - 0.35, ROWS[i], 0.1)),
  };
  const used = new Set<number>();
  ctx.progress(0, 4);
  ctx.say("Number plus dots must make five.");

  function drop(i: number) {
    const cable = cables[i]!;
    const row = ROWS.findIndex(
      (y, k) => !used.has(k) && Math.hypot(cable.to.x + 0.3 - (PLUG - 0.35), cable.to.y - y) < 0.55,
    );
    if (row >= 0 && s.answer[i] === row) {
      used.add(row);
      cable.done = true;
      cable.to.set(PLUG - 0.72, ROWS[row]!, 0.05);
      lay(cable);
      lamps[row]!.color.setHex(GREEN);
      s.done++;
      ctx.progress(s.done, 4);
      sound.clunk();
      ctx.buzz(20);
      ctx.particles.emit(v3(PLUG - 0.35, ROWS[row], 0.2), {
        count: 14,
        color: COLORS[i]!,
        speed: 2.5,
        size: 0.05,
      });
      if (s.done < 4) return ctx.say(`Yes: ${i + 1} and ${4 - i} make five.`);
      s.won = true;
      ctx.say("All connected!");
      ctx.buzz([20, 30, 50]);
      ctx.after(0.5, () => {
        medal.scale.setScalar(0.3);
        medal.position.z = 0.3;
        scene.add(medal);
        present(ctx, v3(0, 0, 1.7), 1.5);
      });
      return;
    }
    if (row >= 0) {
      sound.wrong();
      ctx.buzz([15, 25, 15]);
      ctx.say(`${i + 1} and ${mixed[row]} don't make five.`);
      ctx.miss();
    }
    const from = cable.to.clone();
    ctx.tween(0.25, (t) => {
      cable.to.lerpVectors(from, v3(REST_X, cable.y, 0.1), ease.out(t));
      lay(cable);
    });
  }
  return {
    state: s,
    down(p) {
      const at = s.won ? null : ctx.hit(p, 0.1);
      if (!at) return;
      const far = cables.map((o) => (o.done ? 9 : Math.hypot(o.to.x - at.x, o.to.y - at.y)));
      const i = far.indexOf(Math.min(...far));
      if (far[i]! > 0.8) return;
      s.held = i;
      sound.click();
    },
    move(p) {
      const at = s.held < 0 ? null : ctx.hit(p, 0.1);
      if (!at) return;
      cables[s.held]!.to.set(at.x, at.y, 0.2);
      lay(cables[s.held]!);
    },
    up() {
      if (s.held < 0) return;
      const i = s.held;
      s.held = -1;
      drop(i);
    },
    update(_dt, time) {
      run(bulbs, time);
      cables.forEach((o, i) =>
        o.plug.scale.setScalar(o.done || s.held === i ? 1 : 1 + Math.sin(time * 4 + i) * 0.05),
      );
    },
  };
};
