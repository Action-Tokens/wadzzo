import * as THREE from "three";

import { clamp, matte, mesh, v3 } from "../kit";
import { bulbsAt, cabinet, frameMetal, GREEN, lit, neon, run } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const SIZE = 0.52;
const PAD_Y = -3.2;
const FLOOR = PAD_Y + 0.1 + SIZE + 0.16;
const WALL = 1.8;
const TOP = 3.1;
const GRAVITY = 2;
const THRUST = 4.6;
const PAD = 0.75;
/** The fastest it may touch down, and how much kinder every miss makes it. */
const SAFE = 1.35;
const SAFE_PER_MISS = 0.25;
const COOL = new THREE.Color(GREEN);
const HOT = new THREE.Color(0xff6b5e);

/** Soft landing: hold to fire the rockets, on the side the pin should go, and land it gently. */
export const lander: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const bulbs = cabinet(scene, "SOFT LANDING");
  const steel = frameMetal();

  const star = new THREE.SphereGeometry(0.025, 6, 4);
  const starMat = neon(0xbfffe0, { transparent: true, opacity: 0.6 });
  for (let i = 0; i < 26; i++)
    lit(star, starMat, scene, Math.sin(i * 12.9) * 2.2, Math.cos(i * 7.3) * 3.2 + 0.4, -0.4);

  // The pad.
  const pad = new THREE.Group();
  scene.add(pad);
  mesh(new THREE.BoxGeometry(PAD * 2, 0.2, 0.7), steel, pad, 0, PAD_Y, 0.1);
  const glow = neon(GREEN);
  lit(new THREE.BoxGeometry(PAD * 2 + 0.02, 0.06, 0.72), glow, pad, 0, PAD_Y + 0.08, 0.1);
  bulbs.push(
    ...bulbsAt(
      [-0.6, -0.3, 0, 0.3, 0.6].map((x) => v3(x, PAD_Y - 0.03, 0.47)),
      pad,
      0.045,
    ),
  );
  const beamMat = neon(GREEN, { transparent: true, opacity: 0.1, depthWrite: false });
  lit(new THREE.PlaneGeometry(PAD * 2, 6.2), beamMat, pad, 0, PAD_Y + 3.2, -0.35);
  mesh(new THREE.BoxGeometry(4.7, 0.6, 0.5), matte(0x12382f), scene, 0, -3.6, -0.1);

  // The pin with a rocket on either side.
  medal.scale.setScalar(SIZE);
  const ship = new THREE.Group();
  scene.add(ship);
  ship.add(medal);
  const flameMat = neon(0xffc94d, { transparent: true, opacity: 0.9 });
  const flames = [-1, 1].map((side) => {
    mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.42, 16), steel, ship, side * 0.62, -0.1, 0);
    mesh(new THREE.ConeGeometry(0.09, 0.2, 16), steel, ship, side * 0.62, 0.21, 0);
    mesh(new THREE.BoxGeometry(0.2, 0.06, 0.06), steel, ship, side * 0.52, -0.05, 0);
    const f = lit(new THREE.ConeGeometry(0.1, 0.6, 14), flameMat, ship, side * 0.62, -0.6, 0);
    f.rotation.x = Math.PI;
    return f;
  });

  const s = {
    phase: "wait" as "wait" | "fly" | "down" | "won",
    x: 0,
    y: TOP - 0.4,
    vx: 0,
    vy: 0,
    pad: 0,
    held: false,
    /** Where the finger is, in the world. */
    to: 0,
    misses: 0,
  };
  const safe = () => SAFE + s.misses * SAFE_PER_MISS;
  const roar = ctx.loop({ freq: 420, q: 0.6 });

  function start() {
    s.phase = "wait";
    const side = Math.random() < 0.5 ? -1 : 1;
    Object.assign(s, { x: side * 1.1, y: TOP - 0.4, vx: 0, vy: 0, held: false });
    s.pad = -side * (0.3 + Math.random() * 0.6);
    pad.position.x = s.pad;
    ship.rotation.z = 0;
    ctx.say("Hold to start the rockets.");
  }
  start();

  function touchdown() {
    const on = Math.abs(s.x - s.pad) < PAD;
    const soft = -s.vy < safe();
    s.held = false;
    if (on && soft) {
      s.phase = "won";
      sound.thud();
      ctx.buzz([20, 30, 40]);
      ctx.say("Perfect landing!");
      ctx.tween(0.25, (t) => (ship.rotation.z *= 1 - t));
      ctx.after(0.45, () => {
        // The pin leaves the rockets behind.
        scene.attach(medal);
        present(ctx, v3(0, 0.2, 2), 1.3);
      });
      return;
    }
    s.phase = "down";
    s.misses++;
    sound.wrong();
    ctx.buzz([40, 30, 40]);
    ctx.shake(0.15);
    ctx.say(
      on ? "Too fast! Hold a little longer." : "Next to the pad! Hold on the side you want to go.",
    );
    ctx.particles.emit(v3(s.x, FLOOR - SIZE, 0.3), {
      count: 30,
      color: 0xffb27a,
      speed: 3.5,
      size: 0.06,
    });
    ctx.miss();
    ctx.after(1.1, start);
  }

  const aim = (p: { x: number; y: number }) => {
    const at = ctx.hit(p);
    if (at) s.to = at.x;
  };
  return {
    state: s,
    down(p) {
      if (s.phase !== "wait" && s.phase !== "fly") return;
      if (s.phase === "wait") ctx.say("Slow and gentle. Green means safe.");
      s.phase = "fly";
      s.held = true;
      aim(p);
    },
    move(p) {
      if (s.held) aim(p);
    },
    up() {
      s.held = false;
    },
    update(dt, time) {
      run(bulbs, time);
      const fast = -s.vy > safe();
      glow.color.copy(fast ? HOT : COOL);
      beamMat.color.copy(glow.color);
      if (s.phase === "fly") {
        const side = s.held ? clamp((s.to - s.x) / 1.2, -1, 1) : 0;
        s.vy = clamp(s.vy + ((s.held ? THRUST : 0) - GRAVITY) * dt, -3.4, 2);
        s.vx = (s.vx + side * 3.4 * dt) * Math.exp(-dt * 1.1);
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (Math.abs(s.x) > WALL) {
          s.x = clamp(s.x, -WALL, WALL);
          s.vx *= -0.3;
        }
        if (s.y > TOP) {
          s.y = TOP;
          s.vy = Math.min(0, s.vy);
        }
        ship.rotation.z = -s.vx * 0.16;
        if (s.y <= FLOOR) {
          s.y = FLOOR;
          touchdown();
        }
      } else if (s.phase === "wait") s.y = TOP - 0.4 + Math.sin(time * 2) * 0.08;
      if (s.phase !== "won") medal.rotation.y = Math.sin(time * 1.4) * 0.2;
      ship.position.set(s.x, s.y, 0.15);
      const on = s.held && s.phase === "fly";
      roar.set(on ? 0.12 : 0);
      for (const f of flames) {
        f.visible = on || s.phase === "wait";
        const size = on ? 1 + Math.sin(time * 50) * 0.18 : 0.45;
        f.scale.set(1, size, 1);
        f.position.y = -0.31 - 0.3 * size;
      }
    },
  };
};
