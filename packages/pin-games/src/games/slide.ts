import * as THREE from "three";

import { clamp, COLOR, matte, mesh, painted, TAU, v3 } from "../kit";
import { cabinet, gold, GREEN, lit, neon, run } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const R = 0.46;
const REST_Y = -2.95;
/** Past this line the pin is on its own. */
const LINE_Y = -1.55;
const GOAL_Y = 2;
const SIDE = 2.4 - R;
const END = 3.95 - R;
const SLOWING = 5;
/** The circle's size, and how much every miss adds. */
const GOAL_R = 0.85;
const GOAL_PER_MISS = 0.13;
/** An everyday flick, in units a second. */
const FLICK = 15;

/** Long slide: flick the pin up the lane so it stops inside the circle. */
export const slide: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const bulbs = cabinet(scene, "LONG SLIDE");

  // The lane, with arrows running up it.
  const boards = painted(256, 512, (g) => {
    g.fillStyle = "#12493b";
    g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.08)";
      g.fillRect(i * 32, 0, 32, 512);
    }
  });
  mesh(
    new THREE.PlaneGeometry(4.7, 7.8),
    new THREE.MeshStandardMaterial({ map: boards, roughness: 0.45, envMapIntensity: 0.5 }),
    scene,
    0,
    0,
    -0.3,
  );
  const chevron = new THREE.ShapeGeometry(
    new THREE.Shape(
      [
        [-0.3, -0.12],
        [0, 0.12],
        [0.3, -0.12],
        [0.3, 0],
        [0, 0.24],
        [-0.3, 0],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    ),
  );
  const chevrons = [0, 1, 2, 3].map((i) => {
    const m = neon(GREEN, { transparent: true, opacity: 0.2, depthWrite: false });
    lit(chevron, m, scene, 0, -1.1 + i * 0.5, -0.28);
    return m;
  });
  lit(new THREE.PlaneGeometry(4.6, 0.05), neon(0xffc94d), scene, 0, LINE_Y, -0.27);
  mesh(new THREE.BoxGeometry(4.7, 0.16, 0.4), gold(), scene, 0, 3.85, -0.1);

  // The circle: green rings round a gold middle.
  const goal = new THREE.Group();
  goal.position.set(0, GOAL_Y, -0.27);
  scene.add(goal);
  const fill = neon(GREEN, { transparent: true, opacity: 0.25, depthWrite: false });
  lit(new THREE.CircleGeometry(1, 64), fill, goal);
  lit(new THREE.RingGeometry(0.93, 1, 72), neon(GREEN), goal, 0, 0, 0.005);
  lit(new THREE.RingGeometry(0.5, 0.54, 56), neon(GREEN), goal, 0, 0, 0.005);
  lit(new THREE.CircleGeometry(0.16, 32), neon(0xffc94d), goal, 0, 0, 0.005);

  medal.scale.setScalar(R);
  scene.add(medal);
  const s = {
    phase: "rest" as "rest" | "hold" | "slide" | "back" | "won",
    x: 0,
    y: REST_Y,
    vx: 0,
    vy: 0,
    misses: 0,
    /** How hard the last flick was; 1 stops in the middle. */
    power: 0,
  };
  const goalR = () => GOAL_R + s.misses * GOAL_PER_MISS;
  /** The speed that stops exactly in the middle of the circle, from height `y`. */
  const ideal = (y: number) => Math.sqrt(2 * SLOWING * Math.max(0.1, GOAL_Y - y));
  const hiss = ctx.loop({ freq: 1100, q: 0.5 });
  let size = goalR();
  let trail: { x: number; y: number; t: number }[] = [];
  ctx.say("Flick the pin up to the circle.");

  function flick() {
    const [a, b] = [trail[0], trail.at(-1)];
    const secs = a && b ? (b.t - a.t) / 1000 : 0;
    const up = a && b && secs > 0 ? (b.y - a.y) / secs : 0;
    if (!a || !b || up < 1.5) {
      s.phase = "back";
      ctx.say("Give it a quick flick, upwards.");
      return;
    }
    // Fingers differ a lot: a flick twice as hard goes a third faster, not twice.
    s.power = clamp((up / FLICK) ** 0.4, 0.5, 1.5);
    s.vy = ideal(s.y) * s.power;
    s.vx = clamp((b.x - a.x) / secs / up, -0.5, 0.5) * s.vy * 0.6;
    s.phase = "slide";
    sound.whoosh();
    ctx.buzz(12);
  }
  function stopped() {
    const off = Math.hypot(s.x, s.y - GOAL_Y);
    if (off < goalR()) {
      s.phase = "won";
      ctx.say(off < 0.35 ? "Right in the middle!" : "It's in!");
      sound.clunk();
      ctx.buzz([20, 30, 40]);
      ctx.after(0.45, () => present(ctx, v3(0, 0.3, 2), 1.4));
      return;
    }
    s.misses++;
    sound.wrong();
    ctx.say(
      Math.abs(s.x) > goalR()
        ? "Off to the side. Flick straight up."
        : s.y < GOAL_Y
          ? "Too short. Flick a bit harder."
          : "Too far. Flick a bit softer.",
    );
    ctx.miss();
    s.phase = "won"; // nothing to grab while it waits
    ctx.after(0.7, () => (s.phase = "back"));
  }

  const drag = (p: { x: number; y: number }) => {
    const at = ctx.hit(p, 0);
    if (!at) return;
    const t = performance.now();
    trail.push({ x: at.x, y: at.y, t });
    // Only the last tenth of a second is the flick.
    trail = trail.filter((q) => t - q.t < 100);
    s.x = clamp(at.x, -SIDE, SIDE);
    s.y = clamp(at.y, -END, LINE_Y);
    if (at.y > LINE_Y && trail.length > 1) flick();
  };
  return {
    state: s,
    down(p) {
      const at = s.phase === "rest" || s.phase === "back" ? ctx.hit(p, 0) : null;
      if (!at || Math.hypot(at.x - s.x, at.y - s.y) > 1.3) return;
      s.phase = "hold";
      trail = [];
      drag(p);
      sound.click();
    },
    move(p) {
      if (s.phase === "hold") drag(p);
    },
    up() {
      if (s.phase === "hold") flick();
    },
    update(dt, time) {
      run(bulbs, time);
      const waiting = s.phase === "rest" || s.phase === "back";
      chevrons.forEach((m, i) => {
        m.opacity = waiting ? 0.15 + Math.max(0, Math.sin(time * 5 - i * 0.9)) * 0.6 : 0.12;
      });
      size += (goalR() - size) * (1 - Math.exp(-dt * 6));
      goal.scale.set(size, size, 1);
      fill.opacity = 0.2 + Math.sin(time * 4) * 0.07;
      const speed = Math.hypot(s.vx, s.vy);
      hiss.set(s.phase === "slide" ? Math.min(0.12, speed * 0.02) : 0);
      if (s.phase === "back") {
        const k = 1 - Math.exp(-dt * 9);
        s.x -= s.x * k;
        s.y += (REST_Y - s.y) * k;
        if (Math.hypot(s.x, s.y - REST_Y) < 0.02) s.phase = "rest";
      } else if (s.phase === "slide") {
        const left = Math.max(0, speed - SLOWING * dt);
        const k = speed ? left / speed : 0;
        s.x += ((s.vx * (1 + k)) / 2) * dt;
        s.y += ((s.vy * (1 + k)) / 2) * dt;
        s.vx *= k;
        s.vy *= k;
        if (Math.abs(s.x) > SIDE) {
          s.x = clamp(s.x, -SIDE, SIDE);
          s.vx *= -0.6;
          sound.tick(900, 0.15);
        }
        if (s.y > 3.75 - R) {
          s.y = 3.75 - R;
          s.vy *= -0.35;
          sound.thud();
          ctx.shake(0.06);
        }
        if (speed > 2)
          ctx.particles.emit(v3(s.x, s.y - R, -0.1), {
            count: 1,
            color: COLOR.lime,
            speed: 0.6,
            size: 0.04,
            life: 0.4,
          });
        if (left < 0.02) stopped();
      }
      if (s.phase !== "won" || s.y < GOAL_Y - 9) medal.position.set(s.x, s.y, -0.1);
      if (s.phase === "slide") medal.rotation.z = (medal.rotation.z - s.vy * dt * 0.4) % TAU;
      if (waiting) medal.rotation.z *= Math.exp(-dt * 8);
    },
  };
};
