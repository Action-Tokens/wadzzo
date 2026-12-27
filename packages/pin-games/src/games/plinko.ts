import * as THREE from "three";

import { clamp, COLOR, ease, FONT, matte, mesh, metal, painted, v3 } from "../kit";
import { cabinet, gold, GREEN, neon, run } from "../lights";
import type { Game } from "../types";

const R = 0.3; // the pin, falling
const PEG = 0.09;
const TOP = 3.3;
const TRAYS_Y = -3.2;
const GAP = 1.08;
/** The walls stand just inside the outer pegs' middles, so the pin can never wedge behind one. */
const WALL = 2.4;
const GRAVITY = 13;
const STEP = 1 / 120;
const TRAYS = 5;
const trayX = (i: number) => (i - 2) * GAP;

const PEG_IDLE = new THREE.Color(0xf4c869);
const PEG_LIT = new THREE.Color(0x9dffc4);

/** Peg drop: let the pin fall through the pegs into one of the glowing cups. */
export const plinko: Game = (ctx) => {
  const { scene, sound } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const bulbs = cabinet(scene, "PEG DROP");

  // Pegs: a brass pin with a lamp for a head, which flashes when it is hit.
  const pegs: { x: number; y: number; lit: number; lamp: THREE.MeshBasicMaterial }[] = [];
  const brass = gold();
  const stem = new THREE.CylinderGeometry(PEG * 0.8, PEG, 0.5, 20);
  const head = new THREE.SphereGeometry(PEG, 20, 14);
  for (let row = 0; row < 7; row++) {
    const n = row % 2 ? 4 : 5;
    for (let i = 0; i < n; i++) {
      const [x, y] = [(i - (n - 1) / 2) * GAP, 2.2 - row * 0.7];
      const lamp = neon(PEG_IDLE.getHex());
      mesh(stem, brass, scene, x, y, -0.2).rotation.x = Math.PI / 2;
      mesh(head, lamp, scene, x, y, 0.06).castShadow = false;
      pegs.push({ x, y, lit: 0, lamp });
    }
  }

  // Two winning cups side by side, never the outermost ones only.
  const first = 1 + Math.floor(Math.random() * 2);
  const isGreen = (i: number) => i === first || i === first + 1;
  const divider = metal(0x24393a, 0.35);
  for (let i = 1; i < TRAYS; i++) {
    const x = (i - 2.5) * GAP;
    mesh(new THREE.BoxGeometry(0.08, 1.15, 0.5), divider, scene, x, TRAYS_Y - 0.2, -0.2);
    mesh(new THREE.SphereGeometry(0.075, 14, 10), brass, scene, x, TRAYS_Y + 0.4, -0.02);
  }
  const plate = (win: boolean) =>
    painted(192, 128, (g) => {
      const fill = g.createLinearGradient(0, 0, 0, 128);
      fill.addColorStop(0, win ? "#5dffa6" : "#1b2f30");
      fill.addColorStop(1, win ? "#12a659" : "#101d1f");
      g.fillStyle = fill;
      g.fillRect(0, 0, 192, 128);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = win ? "#04301a" : "#4c6a68";
      g.font = `800 ${win ? 68 : 60}px ${FONT}`;
      g.fillText(win ? "WIN" : "–", 96, 68);
    });
  const beam = painted(8, 128, (g) => {
    const fade = g.createLinearGradient(0, 128, 0, 0);
    fade.addColorStop(0, "rgba(61,240,140,.75)");
    fade.addColorStop(1, "rgba(61,240,140,0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, 8, 128);
  });
  const beams: THREE.MeshBasicMaterial[] = [];
  const plates = Array.from({ length: TRAYS }, (_, i) => {
    const m = neon(0xffffff, { map: plate(isGreen(i)) });
    mesh(new THREE.BoxGeometry(0.98, 0.5, 0.5), m, scene, trayX(i), TRAYS_Y - 0.52, -0.2);
    if (isGreen(i)) {
      const light = neon(0xffffff, { map: beam, transparent: true, depthWrite: false });
      const b = mesh(
        new THREE.PlaneGeometry(0.98, 1.5),
        light,
        scene,
        trayX(i),
        TRAYS_Y + 0.47,
        -0.4,
      );
      b.castShadow = b.receiveShadow = false;
      beams.push(light);
    }
    return m;
  });

  // The rail the pin hangs from, and the line that shows where it will start to fall.
  const rail = mesh(new THREE.CylinderGeometry(0.05, 0.05, WALL * 2, 14), brass, scene, 0, 3.78, 0);
  rail.rotation.z = Math.PI / 2;
  const claw = new THREE.Group();
  scene.add(claw);
  mesh(new THREE.BoxGeometry(0.5, 0.2, 0.26), metal(COLOR.steel, 0.4), claw, 0, 3.78, 0);
  for (const side of [-1, 1])
    mesh(
      new THREE.BoxGeometry(0.06, 0.34, 0.12),
      metal(COLOR.steel, 0.4),
      claw,
      side * 0.27,
      3.6,
      0,
    ).rotation.z = side * 0.25;
  const guideMat = neon(GREEN, { transparent: true, opacity: 0.8 });
  const guide = new THREE.Group();
  scene.add(guide);
  for (let i = 0; i < 5; i++)
    mesh(new THREE.SphereGeometry(0.035, 8, 6), guideMat, guide, 0, TOP - 0.42 - i * 0.14, 0);

  // A fading trail behind the falling pin.
  const trail = Array.from({ length: 10 }, (_, i) => {
    const m = neon(GREEN, { transparent: true, opacity: 0.3 * (1 - i / 10), depthWrite: false });
    const dot = mesh(new THREE.CircleGeometry(R * (0.9 - i * 0.07), 24), m, scene, 0, 0, -0.06);
    dot.castShadow = dot.receiveShadow = false;
    dot.visible = false;
    return dot;
  });
  const been: { x: number; y: number }[] = [];
  /** The cup that was just missed, dimming its red. */
  let missed: { m: THREE.MeshBasicMaterial; t: number } | null = null;

  const { medal } = ctx;
  medal.scale.setScalar(R);
  scene.add(medal);

  type Ball = { x: number; y: number; vx: number; vy: number };
  const start: Ball = { x: 0, y: TOP, vx: 0, vy: 0 };
  const s = {
    phase: "aim" as "aim" | "fall" | "back" | "won",
    held: false,
    clock: 0,
    late: 0,
    ball: start,
    /** Where a pin let go at `x` ends up (the automated checks aim with it). */
    lands: (x: number) => {
      const b = { x, y: TOP, vx: 0, vy: 0 };
      for (let i = 0; i < 1700; i++) if (!fall(b)) return isGreen(trayOf(b.x));
      return false;
    },
    top: TOP,
  };
  const trayOf = (x: number) => clamp(Math.round(x / GAP) + 2, 0, TRAYS - 1);

  /** One small step of falling and bouncing. False once it has reached the trays. */
  function fall(b: Ball, onHit?: (speed: number, peg: (typeof pegs)[number]) => void) {
    b.vy -= GRAVITY * STEP;
    b.x += b.vx * STEP;
    b.y += b.vy * STEP;
    for (const p of pegs) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d >= R + PEG || d === 0) continue;
      const nx = dx / d;
      const ny = dy / d;
      const speed = b.vx * nx + b.vy * ny;
      b.x = p.x + nx * (R + PEG);
      b.y = p.y + ny * (R + PEG);
      if (speed < 0) {
        b.vx -= 1.55 * speed * nx;
        b.vy -= 1.55 * speed * ny;
        // Balanced exactly on top of a peg: tip it off.
        if (Math.abs(nx) < 1e-6) b.vx += 0.2;
        onHit?.(-speed, p);
      }
    }
    if (Math.abs(b.x) > WALL - R) {
      b.x = Math.sign(b.x) * (WALL - R);
      b.vx *= -0.6;
    }
    return b.y > TRAYS_Y;
  }

  function landed() {
    if (s.clock <= 14 && isGreen(trayOf(s.ball.x))) {
      s.phase = "won";
      sound.clunk();
      ctx.buzz([15, 30, 50]);
      ctx.say("In the cup!");
      const from = medal.position.clone();
      ctx.particles.emit(from.clone().setZ(0.4), { count: 60, color: COLOR.lime, gravity: 5 });
      sound.whoosh();
      ctx.tween(
        1.1,
        (t) => {
          medal.position.lerpVectors(from, v3(0, 0.3, 2), ease.inOut(t));
          medal.scale.setScalar(R + (1.3 - R) * ease.inOut(t));
          medal.rotation.set(0, Math.sin(t * Math.PI) * 1.2, medal.rotation.z * (1 - t));
        },
        ctx.win,
      );
      return;
    }
    s.phase = "back";
    sound.thud();
    ctx.say("So close. Try another spot.");
    missed = { m: plates[trayOf(s.ball.x)]!, t: 1 };
    ctx.miss();
    ctx.after(0.8, () => {
      s.phase = "aim";
      s.ball = { x: 0, y: TOP, vx: 0, vy: 0 };
    });
  }

  const aimAt = (p: { x: number; y: number }) => {
    const at = ctx.hit(p);
    if (at) s.ball.x = clamp(at.x, R - WALL, WALL - R);
  };

  return {
    state: s,
    down(p) {
      if (s.phase !== "aim") return;
      s.held = true;
      aimAt(p);
    },
    move(p) {
      if (s.held) aimAt(p);
    },
    up() {
      if (!s.held) return;
      s.held = false;
      s.phase = "fall";
      s.clock = s.late = 0;
      s.ball = { x: s.ball.x, y: TOP, vx: 0, vy: 0 };
      sound.click();
    },
    update(dt, time) {
      run(bulbs, time);
      beams.forEach((b) => (b.opacity = 0.75 + Math.sin(time * 3) * 0.25));
      for (const p of pegs) {
        p.lit = Math.max(0, p.lit - dt * 2.2);
        p.lamp.color.lerpColors(PEG_IDLE, PEG_LIT, p.lit);
      }
      if (missed) {
        missed.t = Math.max(0, missed.t - dt * 1.3);
        missed.m.color.setRGB(1 + missed.t * 3, 1, 1);
        if (!missed.t) missed = null;
      }
      const falling = s.phase === "fall";
      guide.visible = s.phase === "aim";
      if (s.phase === "aim") claw.position.x = guide.position.x = s.ball.x;
      if (falling) been.unshift({ x: s.ball.x, y: s.ball.y });
      else been.length = 0;
      been.length = Math.min(been.length, trail.length * 2);
      trail.forEach((dot, i) => {
        const at = been[i * 2 + 1];
        dot.visible = at !== undefined;
        if (at) dot.position.set(at.x, at.y, -0.06);
      });
      if (s.phase === "won") return;
      if (falling) {
        s.late += dt;
        s.clock += dt;
        while (s.late >= STEP) {
          s.late -= STEP;
          const inAir = fall(s.ball, (speed, peg) => {
            peg.lit = 1;
            if (speed < 0.8) return;
            sound.tick(900 + Math.random() * 900, Math.min(0.15, speed * 0.03));
            ctx.buzz(4);
          });
          if (!inAir || s.clock > 14) {
            landed();
            break;
          }
        }
      }
      medal.position.set(s.ball.x, s.ball.y, 0);
      medal.rotation.z = -s.ball.x * 1.4;
    },
  };
};
