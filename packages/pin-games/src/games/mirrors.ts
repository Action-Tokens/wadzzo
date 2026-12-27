import * as THREE from "three";

import { COLOR, ease, mesh, metal, v3 } from "../kit";
import { gold, GREEN, lit, neon, run, tray } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const N = 4;
const SIZE = 4.4;
const CELL = SIZE / N;

/**
 * Boards, as [column, row] from the top left: the row the light comes in by, the mirrors it needs
 * in order, two that are only there to mislead, and the pin.
 */
const BOARDS = [
  {
    row: 0,
    way: [
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 3],
    ],
    extra: [
      [3, 1],
      [1, 1],
    ],
    pin: [3, 3],
  },
  {
    row: 3,
    way: [
      [1, 3],
      [1, 1],
      [3, 1],
      [3, 0],
    ],
    extra: [
      [2, 2],
      [0, 2],
    ],
    pin: [0, 0],
  },
  {
    row: 1,
    way: [
      [3, 1],
      [3, 3],
      [1, 3],
      [1, 2],
    ],
    extra: [
      [2, 2],
      [0, 0],
    ],
    pin: [0, 2],
  },
] as const;

type Cell = { c: number; r: number };
const where = ({ c, r }: Cell, z = 0) =>
  v3((c + 0.5) * CELL - SIZE / 2, SIZE / 2 - (r + 0.5) * CELL, z);

/** Light path: tap the mirrors until the beam of light reaches the pin. */
export const mirrors: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(5.8, 8, v3(0, 0.7, 0), 4, 30);
  const bulbs = tray(scene, SIZE, "LIGHT PATH");

  // One of the boards, or the same upside down.
  const board = BOARDS[Math.floor(Math.random() * BOARDS.length)]!;
  const flip = Math.random() < 0.5;
  const cell = ([c, r]: readonly [number, number]): Cell => ({ c, r: flip ? N - 1 - r : r });
  const enter = cell([-1, board.row]);
  const home = cell(board.pin);

  const spot = new THREE.CircleGeometry(0.04, 12);
  const dot = neon(GREEN, { transparent: true, opacity: 0.35 });
  for (let c = 0; c < N; c++)
    for (let r = 0; r < N; r++) {
      const p = where({ c, r }, -0.28);
      lit(spot, dot, scene, p.x, p.y, p.z);
    }

  const steel = metal(0x1d2b2c, 0.38);
  const brass = gold();
  const glass = metal(COLOR.chrome, 0.08);
  const base = new THREE.CylinderGeometry(0.47, 0.5, 0.12, 48);
  const items = [...board.way, ...board.extra].map((at) => {
    const g = new THREE.Group();
    g.position.copy(where(cell(at), -0.2));
    scene.add(g);
    mesh(base, steel, g).rotation.x = Math.PI / 2;
    const ring = neon(GREEN);
    lit(new THREE.TorusGeometry(0.47, 0.022, 8, 56), ring, g, 0, 0, 0.06);
    const arm = new THREE.Group();
    g.add(arm);
    mesh(new THREE.BoxGeometry(0.82, 0.1, 0.24), glass, arm, 0, 0, 0.17);
    lit(new THREE.BoxGeometry(0.82, 0.05, 0.02), neon(0xe9fff4), arm, 0, 0, 0.3);
    for (const x of [-0.43, 0.43])
      mesh(new THREE.BoxGeometry(0.08, 0.18, 0.28), brass, arm, x, 0, 0.17);
    return { ...cell(at), g, arm, ring };
  });
  // The lamp on the left, and the pin.
  const lamp = where(enter);
  mesh(new THREE.BoxGeometry(0.5, 0.42, 0.4), brass, scene, -SIZE / 2 - 0.1, lamp.y, 0.1);
  lit(new THREE.CircleGeometry(0.12, 24), neon(0xfff3c4), scene, -SIZE / 2 - 0.1, lamp.y, 0.31);
  medal.scale.setScalar(0.4);
  medal.position.copy(where(home, -0.05));
  scene.add(medal);
  const halo = neon(0xffc94d);
  lit(
    new THREE.TorusGeometry(0.49, 0.03, 8, 56),
    halo,
    scene,
    medal.position.x,
    medal.position.y,
    -0.1,
  );

  const s = {
    /** Which way each mirror leans: 1 is "/", -1 is "\". */
    lean: items.map(() => 1),
    won: false,
    /** The mirrors' right leans, for those that matter (for the automated checks). */
    answer: [] as number[],
    spot: (i: number) => ctx.project(items[i]!.g.position),
  };

  /** Follows the light. It stops at the pin, or leaves the board. */
  function trace(lean: number[]) {
    let [c, r, dc, dr] = [enter.c, enter.r, 1, 0];
    const points = [where({ c, r }).setX(-SIZE / 2)];
    const met: number[] = [];
    let hit = false;
    for (let i = 0; i < 40; i++) {
      c += dc;
      r += dr;
      if (c < 0 || c >= N || r < 0 || r >= N) {
        points.push(where({ c: c - dc * 0.5, r: r - dr * 0.5 }));
        break;
      }
      if (c === home.c && r === home.r) {
        points.push(where(home));
        hit = true;
        break;
      }
      const m = items.findIndex((it) => it.c === c && it.r === r);
      if (m < 0) continue;
      points.push(where({ c, r }));
      met.push(m);
      // Rows count downwards, so "/" turns right into up.
      [dc, dr] = lean[m] === 1 ? [-dr, -dc] : [dr, dc];
    }
    return { points, met, hit };
  }
  for (let n = 0; n < 16; n++) {
    const lean = [0, 1, 2, 3].map((i) => (n & (1 << i) ? 1 : -1));
    const t = trace([...lean, 1, 1]);
    if (t.hit && t.met.length === 4) s.answer = lean;
  }
  // At the start at least three of the four are the wrong way, the first one included.
  const keep = Math.floor(Math.random() * 4);
  s.lean = items.map((_, i) =>
    i < 4 ? s.answer[i]! * (i === keep && i > 0 ? 1 : -1) : Math.random() < 0.5 ? 1 : -1,
  );
  const angle = (lean: number) => (lean * Math.PI) / 4;
  items.forEach(({ arm }, i) => (arm.rotation.z = angle(s.lean[i]!)));

  // The beam: a white core in a green glow.
  const core = neon(0xf2fff7);
  const glow = neon(GREEN, { transparent: true, opacity: 0.35, depthWrite: false });
  const rod = new THREE.BoxGeometry(1, 1, 1);
  const parts = Array.from({ length: 14 }, () => [lit(rod, core, scene), lit(rod, glow, scene)]);
  const tip = lit(new THREE.SphereGeometry(0.11, 16, 12), core, scene);
  function shine() {
    const t = trace(s.lean);
    parts.forEach((pair, i) => {
      const [a, b] = [t.points[i], t.points[i + 1]];
      pair.forEach((m, wide) => {
        m.visible = Boolean(a && b);
        if (!a || !b) return;
        const w = wide ? 0.17 : 0.055;
        m.position.lerpVectors(a, b, 0.5).setZ(0.12);
        m.scale.set(Math.abs(a.x - b.x) + w, Math.abs(a.y - b.y) + w, w);
      });
    });
    tip.position.copy(t.points.at(-1)!).setZ(0.12);
    items.forEach(({ ring }, i) => ring.color.setHex(t.met.includes(i) ? 0xffffff : 0x1f9e60));
    return t;
  }
  shine();
  ctx.say("Tap a mirror to turn it.");

  return {
    state: s,
    down(p) {
      const at = s.won ? null : ctx.hit(p, 0);
      if (!at) return;
      const far = items.map(({ g }) => Math.hypot(g.position.x - at.x, g.position.y - at.y));
      const i = far.indexOf(Math.min(...far));
      if (far[i]! > 0.62) return;
      s.lean[i] = -s.lean[i]!;
      const { arm } = items[i]!;
      const from = arm.rotation.z;
      const to = angle(s.lean[i]);
      ctx.tween(0.14, (t) => (arm.rotation.z = from + (to - from) * ease.out(t)));
      sound.click();
      ctx.buzz(10);
      const { hit, met } = shine();
      if (!hit) {
        if (met.includes(i)) sound.tick(1500 + met.length * 250, 0.12);
        return;
      }
      s.won = true;
      halo.color.setHex(0xffffff);
      ctx.say("The light is on it!");
      ctx.buzz([20, 30, 50]);
      ctx.shake(0.08);
      ctx.particles.emit(v3(medal.position.x, medal.position.y, 0.3), {
        count: 40,
        color: 0xfff3c4,
        speed: 3,
      });
      ctx.after(0.6, () => present(ctx, v3(0, 0, 1.7), 1.5));
    },
    update(_dt, time) {
      run(bulbs, time);
      glow.opacity = 0.3 + Math.sin(time * 9) * 0.07;
      tip.scale.setScalar(1 + Math.sin(time * 12) * 0.15);
      if (!s.won) medal.rotation.y = Math.sin(time * 1.4) * 0.3;
    },
  };
};
