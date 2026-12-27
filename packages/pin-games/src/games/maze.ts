import * as THREE from "three";

import { clamp, mesh, v3 } from "../kit";
import { gold, GREEN, lit, neon, run, tray } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const SIZE = 4.4;
const BALL = 0.27;
const WALL = 0.07;
const HOLE = 0.29;
/** How near a hole's middle the pin falls in. A little less with every miss. */
const FALL = 0.22;
/** Dragging this far tilts the board all the way. */
const FULL = 1.1;
const EDGE = SIZE / 2 - BALL;

/** Three shelves, open at the right, the left and the right: [from, to, height]. */
const SHELVES = [
  [-2.2, 1.15, 1.1],
  [-1.15, 2.2, 0],
  [-2.2, 1.15, -1.1],
] as const;
/** One hole in each lane after the first: high, low, high. */
const HOLES = [
  [0.1, 0.8],
  [-0.1, -0.8],
  [0.2, -1.42],
] as const;
const START = [-1.7, 1.65] as const;
const CUP = [-1.7, -1.65] as const;

/** Labyrinth: drag to tilt the board and roll the pin into the lit cup, past the holes. */
export const maze: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(5.6, 8, v3(0, 0.7, 0), 4, 30);
  const board = new THREE.Group();
  scene.add(board);
  const bulbs = tray(board, SIZE, "LABYRINTH");

  const brass = gold();
  for (const [from, to, y] of SHELVES) {
    mesh(new THREE.BoxGeometry(to - from, WALL * 2, 0.36), brass, board, (from + to) / 2, y, -0.1);
    lit(
      new THREE.BoxGeometry(to - from, 0.035, 0.02),
      neon(0xffe2a0),
      board,
      (from + to) / 2,
      y,
      0.09,
    );
  }
  const black = neon(0x010403);
  const danger = neon(0xff7a66);
  for (const [x, y] of HOLES) {
    lit(new THREE.CircleGeometry(HOLE, 40), black, board, x, y, -0.28);
    lit(new THREE.TorusGeometry(HOLE, 0.03, 8, 48), danger, board, x, y, -0.27);
  }
  const cup = neon(GREEN);
  const cupGlow = neon(GREEN, { transparent: true, opacity: 0.3, depthWrite: false });
  lit(new THREE.CircleGeometry(0.4, 40), cupGlow, board, CUP[0], CUP[1], -0.28);
  lit(new THREE.TorusGeometry(0.4, 0.05, 10, 56), cup, board, CUP[0], CUP[1], -0.25);
  // Arrows along the way.
  const arrow = new THREE.ShapeGeometry(
    new THREE.Shape([
      new THREE.Vector2(-0.07, 0.09),
      new THREE.Vector2(0.09, 0),
      new THREE.Vector2(-0.07, -0.09),
    ]),
  );
  const arrowMat = neon(GREEN, { transparent: true, opacity: 0.45 });
  for (const [x, y, turn] of [
    [-0.4, 1.65, 0],
    [1.7, 1.1, -Math.PI / 2],
    [0.9, 0.55, Math.PI],
    [-1.7, 0, -Math.PI / 2],
    [-0.9, -0.55, 0],
    [1.7, -1.1, -Math.PI / 2],
    [0.9, -1.65, Math.PI],
  ] as const)
    lit(arrow, arrowMat, board, x, y, -0.28).rotation.z = turn;

  medal.scale.setScalar(BALL);
  board.add(medal);

  const s = {
    phase: "roll" as "roll" | "fall" | "won",
    x: START[0] as number,
    y: START[1] as number,
    vx: 0,
    vy: 0,
    /** How far the board is tilted, -1..1 each way. */
    tx: 0,
    ty: 0,
    /** Where a fallen pin starts again: the beginning of the lane it was in. */
    lane: 0,
    misses: 0,
  };
  const LANES = [START, [1.7, 0.6], [-1.7, -0.5], [1.7, -1.65]] as const;
  let grab: THREE.Vector3 | null = null;
  let [wantX, wantY] = [0, 0];
  const roll = ctx.loop({ freq: 260, q: 0.8 });
  ctx.progress(0, 4);
  ctx.say("Drag right to start rolling.");

  function move(dt: number) {
    s.vx = (s.vx + s.tx * 6.5 * dt) * Math.exp(-dt * 1.5);
    s.vy = (s.vy + s.ty * 6.5 * dt) * Math.exp(-dt * 1.5);
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    /** Off a wall whose surface points along (`nx`, `ny`). */
    const bounce = (nx: number, ny: number) => {
      const into = s.vx * nx + s.vy * ny;
      if (into >= 0) return;
      if (into < -0.9) {
        sound.tick(900, 0.1);
        ctx.buzz(6);
      }
      s.vx -= 1.3 * into * nx;
      s.vy -= 1.3 * into * ny;
    };
    if (Math.abs(s.x) > EDGE) {
      bounce(-Math.sign(s.x), 0);
      s.x = clamp(s.x, -EDGE, EDGE);
    }
    if (Math.abs(s.y) > EDGE) {
      bounce(0, -Math.sign(s.y));
      s.y = clamp(s.y, -EDGE, EDGE);
    }
    for (const [from, to, y] of SHELVES) {
      const [dx, dy] = [s.x - clamp(s.x, from, to), s.y - y];
      const d = Math.hypot(dx, dy) || 1e-4;
      if (d >= BALL + WALL) continue;
      const [nx, ny] = [dx / d, dy / d];
      s.x += nx * (BALL + WALL - d);
      s.y += ny * (BALL + WALL - d);
      bounce(nx, ny);
    }
  }
  function drop() {
    s.phase = "fall";
    s.misses++;
    sound.wrong();
    ctx.buzz([20, 30, 20]);
    ctx.say("It fell in! Keep to the other side of the hole.");
    ctx.miss();
    const hole = HOLES.reduce((a, b) =>
      Math.hypot(a[0] - s.x, a[1] - s.y) < Math.hypot(b[0] - s.x, b[1] - s.y) ? a : b,
    );
    const from = v3(s.x, s.y, -0.12);
    ctx.tween(
      0.3,
      (t) => {
        medal.position.lerpVectors(from, v3(hole[0], hole[1], -0.27), t);
        medal.scale.setScalar(BALL * (1 - t * 0.9));
      },
      () =>
        ctx.after(0.3, () => {
          const [x, y] = LANES[s.lane]!;
          Object.assign(s, { x, y, vx: 0, vy: 0, phase: "roll" });
          ctx.tween(0.2, (t) => medal.scale.setScalar(BALL * (0.3 + 0.7 * t)));
        }),
    );
  }
  function home() {
    s.phase = "won";
    ctx.progress(4, 4);
    ctx.say("Home!");
    sound.clunk();
    ctx.buzz([20, 30, 40]);
    ctx.tween(0.3, () => medal.position.set(CUP[0], CUP[1], -0.1));
    ctx.after(0.4, () => {
      scene.attach(medal);
      present(ctx, v3(0, 0, 1.7), 1.5);
    });
  }

  return {
    state: s,
    down(p) {
      grab = ctx.hit(p);
    },
    move(p) {
      const at = grab && ctx.hit(p);
      if (!at || !grab) return;
      const d = at.sub(grab).divideScalar(FULL).clampLength(0, 1);
      [wantX, wantY] = [d.x, d.y];
    },
    up() {
      grab = null;
      [wantX, wantY] = [0, 0];
    },
    update(dt, time) {
      run(bulbs, time);
      const k = 1 - Math.exp(-dt * 12);
      s.tx += (wantX - s.tx) * k;
      s.ty += (wantY - s.ty) * k;
      board.rotation.set(
        s.phase === "won" ? 0 : -s.ty * 0.2,
        s.phase === "won" ? 0 : s.tx * 0.2,
        0,
      );
      cupGlow.opacity = 0.25 + Math.sin(time * 5) * 0.12;
      roll.set(s.phase === "roll" ? Math.min(0.09, Math.hypot(s.vx, s.vy) * 0.035) : 0);
      if (s.phase !== "roll") return;
      // Small steps, so it never jumps through a wall.
      const steps = Math.ceil(dt / 0.008);
      for (let i = 0; i < steps; i++) move(dt / steps);
      medal.position.set(s.x, s.y, -0.12);
      medal.rotation.z = -s.x * 1.6;

      const lane = Math.max(s.lane, s.y > 1.1 ? 0 : s.y > 0 ? 1 : s.y > -1.1 ? 2 : 3);
      if (lane > s.lane) {
        s.lane = lane;
        ctx.progress(lane, 4);
        ctx.say(
          [
            "",
            "Now left, under the hole.",
            "Right, above the hole.",
            "Last lane: left to the cup.",
          ][lane]!,
        );
      }
      const near = Math.max(0.12, FALL - s.misses * 0.025);
      if (HOLES.some(([x, y]) => Math.hypot(s.x - x, s.y - y) < near)) return drop();
      if (Math.hypot(s.x - CUP[0], s.y - CUP[1]) < 0.3) home();
    },
  };
};
