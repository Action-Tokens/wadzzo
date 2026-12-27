import * as THREE from "three";

import { COLOR, ease, FONT, mesh, metal, painted, v3 } from "../kit";
import { GREEN, lit, neon, run, tray } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const N = 3;
const SIZE = 4.4;
const CELL = SIZE / N;
/** Moves away from finished at the start: always solvable, never a long puzzle. */
const MIXED = 7;
const place = (cell: number) =>
  v3((cell % N) * CELL - SIZE / 2 + CELL / 2, SIZE / 2 - CELL / 2 - Math.floor(cell / N) * CELL, 0);
const next = (a: number, b: number) =>
  Math.abs((a % N) - (b % N)) + Math.abs(Math.floor(a / N) - Math.floor(b / N)) === 1;

/** Mosaic: slide the tiles next to the gap until the pin's picture is whole again. */
export const mosaic: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(5.6, 8, v3(0, 0.7, 0), 4, 30);
  const bulbs = tray(scene, SIZE, "MOSAIC");

  const edge = metal(COLOR.brass, 0.3);
  const body = new THREE.BoxGeometry(CELL - 0.06, CELL - 0.06, 0.22);
  const picture = new THREE.MeshStandardMaterial({ map: ctx.face, roughness: 0.6 });
  /** Tile `i` carries piece `i` of the picture; the last piece is the gap. */
  const tiles = Array.from({ length: N * N - 1 }, (_, i) => {
    const g = new THREE.Group();
    mesh(body, edge, g);
    const front = new THREE.PlaneGeometry(CELL - 0.14, CELL - 0.14);
    const uv = front.getAttribute("uv") as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++)
      uv.setXY(k, ((i % N) + uv.getX(k)) / N, (N - 1 - Math.floor(i / N) + uv.getY(k)) / N);
    mesh(front, picture, g, 0, 0, 0.115);
    // A small number, for pictures that look the same all over.
    const number = painted(64, 64, (c) => {
      c.fillStyle = "rgba(6,26,24,.85)";
      c.beginPath();
      c.arc(32, 32, 30, 0, 7);
      c.fill();
      c.fillStyle = "#eafff2";
      c.font = `800 38px ${FONT}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(String(i + 1), 32, 34);
    });
    lit(
      new THREE.PlaneGeometry(0.3, 0.3),
      neon(0xffffff, { map: number, transparent: true }),
      g,
      -CELL / 2 + 0.27,
      CELL / 2 - 0.27,
      0.125,
    );
    const ok = neon(GREEN, { transparent: true, opacity: 0 });
    lit(new THREE.PlaneGeometry(CELL - 0.2, 0.05), ok, g, 0, -CELL / 2 + 0.11, 0.125);
    scene.add(g);
    return { g, ok };
  });

  const s = {
    /** The cell each tile is in, and the empty one. */
    at: tiles.map((_, i) => i),
    gap: N * N - 1,
    busy: false,
    won: false,
    /** Tiles to tap, in order, to finish from the start (for the automated checks). */
    answer: [] as number[],
    spot: (tile: number) => ctx.project(tiles[tile]!.g.position),
  };
  // Mixed by real moves, never straight back.
  for (let last = -1; s.answer.length < MIXED;) {
    const near = s.at.map((_, i) => i).filter((i) => i !== last && next(s.at[i]!, s.gap));
    last = near[Math.floor(Math.random() * near.length)]!;
    s.answer.unshift(last);
    [s.at[last], s.gap] = [s.gap, s.at[last]!];
  }
  tiles.forEach(({ g }, i) => g.position.copy(place(s.at[i]!)));
  const right = () => s.at.filter((cell, i) => cell === i).length;
  ctx.progress(right(), tiles.length);
  ctx.say("Tap a tile next to the gap.");

  function finish() {
    s.won = true;
    ctx.say("The picture is whole!");
    ctx.buzz([20, 30, 50]);
    ctx.shake(0.1);
    ctx.after(0.5, () => {
      medal.position.set(0, 0, 0.3);
      medal.scale.setScalar(0.5);
      scene.add(medal);
      tiles.forEach(({ g }) => {
        const from = g.position.clone();
        ctx.tween(0.5, (t) => {
          g.position.copy(from).multiplyScalar(1 - ease.inOut(t));
          g.scale.setScalar(1 - t * 0.95);
          g.visible = t < 1;
        });
      });
      present(ctx, v3(0, 0, 1.6), 1.6);
    });
  }
  function slide(tile: number) {
    const from = place(s.at[tile]!);
    const to = place(s.gap);
    [s.at[tile], s.gap] = [s.gap, s.at[tile]!];
    s.busy = true;
    sound.click();
    ctx.buzz(8);
    ctx.tween(
      0.13,
      (t) => tiles[tile]!.g.position.lerpVectors(from, to, ease.out(t)),
      () => {
        s.busy = false;
        const done = right();
        ctx.progress(done, tiles.length);
        if (s.at[tile] === tile) sound.tick(1700, 0.16);
        if (done === tiles.length) finish();
        else if (done >= tiles.length - 2) ctx.say("Nearly there.");
      },
    );
  }

  return {
    state: s,
    down(p) {
      const at = s.busy || s.won ? null : ctx.hit(p, 0.11);
      if (!at || Math.abs(at.x) > SIZE / 2 || Math.abs(at.y) > SIZE / 2) return;
      const cell =
        Math.min(N - 1, Math.floor((SIZE / 2 - at.y) / CELL)) * N +
        Math.min(N - 1, Math.floor((at.x + SIZE / 2) / CELL));
      const tile = s.at.indexOf(cell);
      if (tile < 0) return;
      if (next(cell, s.gap)) return slide(tile);
      // It can't move: a small shiver says so.
      const { g } = tiles[tile]!;
      const { x } = place(cell);
      s.busy = true;
      ctx.say("Only tiles next to the gap can move.");
      ctx.tween(
        0.2,
        (t) => (g.position.x = x + Math.sin(t * Math.PI * 4) * 0.05 * (1 - t)),
        () => (s.busy = false),
      );
    },
    update(dt, time) {
      run(bulbs, time);
      tiles.forEach(({ ok }, i) => {
        const to = s.at[i] === i ? 1 : 0;
        ok.opacity += (to - ok.opacity) * (1 - Math.exp(-dt * 10));
      });
    },
  };
};
