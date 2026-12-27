import { clamp, painted, v3 } from "../kit";
import { lit, neon, run, tray } from "../lights";
import { present } from "../present";
import type { Game } from "../types";
import * as THREE from "three";

const SIZE = 4.4;
const PX = 512;
const DIAGONAL = SIZE * Math.SQRT2;
/** The foil gives way this fast (units a second); pull further ahead than `GRIP` and it slips. */
const GIVES = 2.6;
const GRIP = 1.5;
const GRIP_PER_MISS = 0.4;
/** With the fold this far in, the rest comes off by itself. */
const ENOUGH = 2.3;

/** Unseal: take the loose corner and peel the foil off the pin, steadily. */
export const peel: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(5.6, 8, v3(0, 0.7, 0), 4, 30);
  const bulbs = tray(scene, SIZE, "UNSEAL");
  medal.scale.setScalar(1.35);
  medal.position.z = -0.1;
  scene.add(medal);

  // Foil with a pattern, painted once; the fold is painted from it.
  const foil = painted(PX, PX, (c) => {
    const shine = c.createLinearGradient(0, 0, PX, PX);
    ["#0f5a45", "#2aa777", "#13644c", "#38c48c", "#0f5a45"].forEach((k, i) =>
      shine.addColorStop(i / 4, k),
    );
    c.fillStyle = shine;
    c.fillRect(0, 0, PX, PX);
    c.fillStyle = "rgba(255,201,77,.55)";
    for (let y = 32; y < PX; y += 64)
      for (let x = 32 + (((y / 64) % 2) | 0) * 32; x < PX + 32; x += 64) {
        c.beginPath();
        c.arc(x, y, 6, 0, 7);
        c.fill();
      }
  }).image;
  let g!: CanvasRenderingContext2D;
  const map = painted(PX, PX, (c) => (g = c));
  const sheet = neon(0xffffff, { map, transparent: true });
  const cover = lit(new THREE.PlaneGeometry(SIZE, SIZE), sheet, scene, 0, 0, 0.22);

  const s = {
    phase: "peel" as "peel" | "slip" | "won",
    /** How far the fold is from the loose corner, and how far the finger wants it. */
    fold: 0.45,
    want: 0.45,
    held: false,
    misses: 0,
    /** The loose corner on the canvas. */
    tip: () => ctx.project(corner().setZ(0.22)),
  };
  const corner = () => v3(SIZE / 2 - s.fold * Math.SQRT2, SIZE / 2 - s.fold * Math.SQRT2);
  const grip = () => GRIP + s.misses * GRIP_PER_MISS;
  const rip = ctx.loop({ freq: 2400, q: 0.5 });
  ctx.say("Take the loose corner.");

  /** Paints the foil with everything before the fold turned over. */
  function paint() {
    const f = (s.fold / SIZE) * PX;
    const n = Math.SQRT1_2;
    // Distance from the top right corner, along the diagonal.
    const far = (x: number, y: number) => (PX - x) * n + y * n;
    const cut = (keep: (d: number) => boolean) => {
      const square = [
        [0, 0],
        [PX, 0],
        [PX, PX],
        [0, PX],
      ] as const;
      const out: [number, number][] = [];
      square.forEach(([x, y], i) => {
        const [u, w] = square[(i + 1) % 4]!;
        const [a, b] = [far(x, y), far(u, w)];
        if (keep(a)) out.push([x, y]);
        if (keep(a) !== keep(b)) {
          const t = (f - a) / (b - a);
          out.push([x + (u - x) * t, y + (w - y) * t]);
        }
      });
      return out;
    };
    const path = (points: [number, number][]) => {
      g.beginPath();
      points.forEach(([x, y]) => g.lineTo(x, y));
      g.closePath();
    };
    g.clearRect(0, 0, PX, PX);
    g.save();
    path(cut((d) => d > f));
    g.clip();
    g.drawImage(foil, 0, 0);
    g.restore();
    // The turned part, mirrored over the fold: its pale back.
    path(
      cut((d) => d <= f).map(([x, y]) => {
        const by = 2 * (f - far(x, y)) * n;
        return [x - by, y + by];
      }),
    );
    const at = (d: number) => [PX - d * n, d * n] as const;
    const back = g.createLinearGradient(...at(f), ...at(2 * f));
    back.addColorStop(0, "#6f8f80");
    back.addColorStop(0.18, "#f2fff8");
    back.addColorStop(0.5, "#b9d6c8");
    back.addColorStop(1, "#8fb3a2");
    g.shadowColor = "rgba(0,0,0,.6)";
    g.shadowBlur = 18;
    g.fillStyle = back;
    g.fill();
    g.shadowBlur = 0;
    map.needsUpdate = true;
  }

  function slip() {
    s.phase = "slip";
    s.held = false;
    s.misses++;
    sound.wrong();
    ctx.buzz([15, 25, 15]);
    ctx.say("It slipped! Peel a little slower.");
    ctx.miss();
    const from = s.fold;
    const to = Math.max(0.45, from * 0.6);
    ctx.tween(
      0.35,
      (t) => (s.fold = s.want = from + (to - from) * t),
      () => (s.phase = "peel"),
    );
  }
  function open() {
    s.phase = "won";
    s.held = false;
    sound.whoosh();
    ctx.say("Unsealed!");
    ctx.buzz([20, 30, 50]);
    const from = s.fold;
    ctx.tween(
      0.4,
      (t) => {
        s.fold = from + (DIAGONAL - from) * t;
        cover.position.set(-t, -t, 0.22 + t);
        sheet.opacity = 1 - t * t;
      },
      () => {
        cover.visible = false;
        present(ctx, v3(0, 0, 1.6), 1.6);
      },
    );
  }
  const pull = (p: { x: number; y: number }) => {
    const at = ctx.hit(p, 0.22);
    // The corner lands on the finger, so the fold is halfway.
    if (at) s.want = clamp((SIZE / 2 - at.x + SIZE / 2 - at.y) / Math.SQRT2 / 2, 0.45, DIAGONAL);
  };
  return {
    state: s,
    down(p) {
      const at = s.phase === "peel" ? ctx.hit(p, 0.22) : null;
      if (!at) return;
      if (at.distanceTo(corner().setZ(0.22)) > 1.25) return ctx.say("Take it by the loose corner.");
      s.held = true;
      sound.click();
    },
    move(p) {
      if (s.held) pull(p);
    },
    up() {
      s.held = false;
      s.want = s.fold;
    },
    update(dt, time) {
      run(bulbs, time);
      let moved = 0;
      if (s.phase === "peel") {
        if (s.held && s.want - s.fold > grip()) slip();
        else {
          moved = clamp(s.want - s.fold, -GIVES * dt, GIVES * dt);
          s.fold += moved;
          if (moved > 0.02) ctx.buzz(3);
          if (s.fold > ENOUGH) open();
        }
      }
      if (s.phase === "peel" && !s.held && s.fold < 0.5)
        s.fold = s.want = 0.45 + Math.sin(time * 4) * 0.04;
      rip.set(Math.min(0.12, (Math.abs(moved) / dt) * 0.05));
      if (cover.visible) paint();
    },
  };
};
