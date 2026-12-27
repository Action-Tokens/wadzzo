import * as THREE from "three";

import {
  COLOR,
  clamp,
  cord,
  ease,
  matte,
  mesh,
  metal,
  brushed,
  painted,
  stretch,
  TAU,
  v3,
} from "../kit";
import { bulbsAt, circle, frameMetal, gold, GREEN, lit, neon, run, sign } from "../lights";
import type { Point } from "../stage";
import type { Game } from "../types";

const TARGET_Z = -9;
const GRAVITY = 12;
const SPEED = 16;
const POST_L = v3(-1.15, -1.9, 0.2);
const POST_R = v3(1.15, -1.9, 0.2);
const REST = v3(0, -1.9, 0.45);
/** The shortest pull that fires (pixels). */
const MIN_PULL = 40;
/** How far off the middle still catches. It grows a little with every miss, so nobody is stuck. */
const CATCH = 1.4;
const CATCH_PER_MISS = 0.15;
const MAX_CATCH = 2.2;

/** Net launcher: pull the sling back, aim, and throw a net over the drifting pin. */
export const sling: Game = (ctx) => {
  const { scene, camera, sound } = ctx;

  // The camera stands still; only its shape follows the screen.
  ctx.frame(5.6, 8.8, v3(0, -0.6, 0), 5, 45);
  if (!ctx.seeThrough) scene.fog = new THREE.Fog(0x0b0f0d, 14, 36);

  const gun = metal(COLOR.gunmetal, 0.45, { roughnessMap: brushed() });
  // The hall: floor, posts and the big ring. Over a live camera the street is the scenery.
  if (!ctx.seeThrough) {
    const tiles = painted(
      256,
      256,
      (g) => {
        g.fillStyle = "#10161a";
        g.fillRect(0, 0, 256, 256);
        g.strokeStyle = "#2c4640";
        g.lineWidth = 3;
        g.strokeRect(0, 0, 256, 256);
      },
      { repeat: 30 },
    );
    mesh(
      new THREE.PlaneGeometry(60, 60),
      matte(0xffffff, { map: tiles }),
      scene,
      0,
      -5.1,
      -20,
    ).rotation.x = -Math.PI / 2;
    const glow = new THREE.MeshBasicMaterial({ color: COLOR.glow });
    const dim = new THREE.MeshBasicMaterial({ color: 0x22362c });
    for (let i = 0; i < 5; i++)
      for (const x of [-5, 5]) {
        mesh(new THREE.BoxGeometry(0.16, 4.9, 0.16), gun, scene, x, -2.65, -4 - i * 5);
        mesh(new THREE.BoxGeometry(0.2, 0.12, 0.2), glow, scene, x, -0.15, -4 - i * 5);
      }
    mesh(new THREE.TorusGeometry(5.2, 0.12, 10, 96), gun, scene, 0, 1, -16);
    for (let i = 0; i < 24; i++) {
      const a = (i * TAU) / 24;
      const lamp = mesh(
        new THREE.BoxGeometry(0.09, 0.38, 0.09),
        i % 6 ? dim : glow,
        scene,
        Math.cos(a) * 4.75,
        1 + Math.sin(a) * 4.75,
        -16,
      );
      lamp.rotation.z = a + Math.PI / 2;
    }
  }

  // The launcher: a sign for a foot, two arms with a neon line, two glowing bands and the net.
  const bulbs = sign("NET LAUNCHER", scene, 4.4, -4.35, 0.2);
  const brass = gold();
  const steel = frameMetal();
  const line = neon(GREEN);
  mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.3, 48), steel, scene, 0, -3.66, 0.2);
  lit(new THREE.TorusGeometry(0.76, 0.03, 8, 64), line, scene, 0, -3.5, 0.2).rotation.x =
    Math.PI / 2;
  for (const post of [POST_L, POST_R]) {
    const side = Math.sign(post.x);
    const bend = (z: number) =>
      new THREE.CatmullRomCurve3([
        v3(side * 0.2, -3.6, 0.3 + z),
        v3(side * 0.5, -3.1, 0.3 + z),
        v3(side * 1.08, -2.6, 0.24 + z),
        post.clone().setZ(post.z + z),
      ]);
    mesh(new THREE.TubeGeometry(bend(0), 40, 0.16, 16), steel, scene);
    lit(new THREE.TubeGeometry(bend(0.15), 40, 0.03, 8), line, scene);
    mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.12, 28),
      brass,
      scene,
      post.x,
      post.y - 0.1,
      post.z,
    );
    mesh(
      new THREE.CylinderGeometry(0.17, 0.2, 0.24, 28),
      steel,
      scene,
      post.x,
      post.y + 0.06,
      post.z,
    );
    mesh(new THREE.SphereGeometry(0.13, 20, 14), brass, scene, post.x, post.y + 0.24, post.z);
  }
  const band = neon(COLOR.lime);
  const bands = [cord(0.045, band, scene), cord(0.045, band, scene)] as const;
  const rope = cord(0.016, neon(GREEN, { transparent: true, opacity: 0.8 }), scene);

  const net = new THREE.Group();
  scene.add(net);
  mesh(new THREE.TorusGeometry(0.55, 0.05, 12, 56), brass, net);
  lit(new THREE.TorusGeometry(0.55, 0.022, 8, 56), line, net, 0, 0, 0.05);
  const strands: number[] = [];
  for (let i = -4; i <= 4; i++) {
    const a = (i / 5) * 0.55;
    const b = Math.sqrt(0.55 ** 2 - a * a);
    strands.push(a, -b, 0, a, b, 0, -b, a, 0, b, a, 0);
  }
  const mash = new THREE.BufferGeometry();
  mash.setAttribute("position", new THREE.Float32BufferAttribute(strands, 3));
  net.add(
    new THREE.LineSegments(
      mash,
      new THREE.LineBasicMaterial({ color: 0xc9ffe0, transparent: true, opacity: 0.85 }),
    ),
  );

  // The pin, drifting in a figure of eight.
  const target = new THREE.Group();
  scene.add(target);
  target.add(ctx.medal);
  // It flies in a dark ring with a neon edge, small lamps, and a pair of glowing wings.
  mesh(new THREE.TorusGeometry(1.22, 0.11, 14, 80), steel, target);
  lit(new THREE.TorusGeometry(1.36, 0.03, 8, 90), line, target, 0, 0, 0.04);
  const lamps = bulbsAt(circle(18, 1.22, 0.11), target, 0.045);
  const wings = [-1, 1].map((side) => {
    const wing = new THREE.Group();
    wing.position.x = side * 1.34;
    target.add(wing);
    for (let i = 0; i < 3; i++) {
      const m = neon(GREEN, { transparent: true, opacity: 0.9 - i * 0.25 });
      const feather = lit(new THREE.CapsuleGeometry(0.05, 0.62 - i * 0.14, 4, 10), m, wing);
      feather.position.set(side * (0.3 - i * 0.05), 0.16 - i * 0.2, 0);
      feather.rotation.z = -side * (1.15 + i * 0.25);
    }
    return { wing, side };
  });

  // Rings of light behind the flying net.
  const trail = Array.from({ length: 7 }, (_, i) => {
    const m = neon(GREEN, { transparent: true, opacity: 0.4 * (1 - i / 7), depthWrite: false });
    const ring = lit(new THREE.TorusGeometry(0.5, 0.02, 6, 40), m, scene);
    ring.visible = false;
    return ring;
  });
  const been: { at: THREE.Vector3; size: number }[] = [];

  // Where the net will go.
  const aimMat = neon(COLOR.lime, { transparent: true, opacity: 0.9, depthTest: false });
  const cross = new THREE.Group();
  cross.visible = false;
  scene.add(cross);
  mesh(new THREE.TorusGeometry(0.55, 0.03, 6, 48), aimMat, cross);
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4;
    mesh(
      new THREE.BoxGeometry(0.28, 0.05, 0.02),
      aimMat,
      cross,
      Math.cos(a) * 0.76,
      Math.sin(a) * 0.76,
    ).rotation.z = a;
  }
  const dots = Array.from({ length: 14 }, () => {
    const d = mesh(new THREE.SphereGeometry(0.035, 8, 6), aimMat, scene);
    d.visible = false;
    return d;
  });

  const s = {
    phase: "ready" as "ready" | "flight" | "caught",
    drag: null as Point | null,
    pull: { x: 0, y: 0 },
    vel: v3(),
    misses: 0,
    /** Where the pin is now, and where the net would land with this pull. */
    target: target.position,
    aim: v3(),
  };
  const creak = ctx.loop({ freq: 240, q: 8 });

  const launchVel = () => v3(-s.pull.x * 0.028, 2.5 + s.pull.y * 0.045, -SPEED);
  const netAt = () =>
    v3(clamp(s.pull.x * 0.006, -0.9, 0.9), REST.y - s.pull.y * 0.006, REST.z + s.pull.y * 0.01);
  const path = (from: THREE.Vector3, vel: THREE.Vector3, t: number) =>
    v3(from.x + vel.x * t, from.y + vel.y * t - (GRAVITY * t * t) / 2, from.z + vel.z * t);
  const showAim = (on: boolean) => {
    cross.visible = on;
    dots.forEach((d) => (d.visible = on));
  };

  function reload() {
    s.phase = "ready";
    s.drag = null;
    s.pull = { x: 0, y: 0 };
    net.position.copy(REST);
    net.rotation.set(0, 0, 0);
    net.scale.setScalar(1);
    rope.visible = false;
  }
  reload();

  function caught() {
    s.phase = "caught";
    sound.click();
    sound.thud();
    ctx.buzz([20, 30, 40]);
    ctx.shake(0.25);
    ctx.particles.emit(target.position, { count: 40, color: 0xbff5d4, speed: 4, size: 0.09 });
    ctx.say("Got it! Reeling it in.");
    sound.whoosh();
    const from = target.position.clone();
    const to = v3(0, -0.4, 1.5);
    net.rotation.set(0, 0, 0);
    ctx.tween(
      1,
      (t) => {
        target.position.lerpVectors(from, to, ease.inOut(t));
        net.position.copy(target.position);
        net.position.z += 0.35; // in front of the pin, not through it
        net.rotation.z = Math.sin(t * 18) * 0.25 * (1 - t);
        net.scale.setScalar(2.1 - t * 0.2);
        stretch(rope, REST, net.position);
      },
      ctx.win,
    );
  }

  return {
    state: s,
    down(p) {
      if (s.phase === "ready") s.drag = p;
    },
    move(p) {
      if (!s.drag || s.phase !== "ready") return;
      const before = s.pull.y;
      s.pull = { x: clamp(p.x - s.drag.x, -160, 160), y: clamp(p.y - s.drag.y, 0, 220) };
      if (Math.floor(before / 26) !== Math.floor(s.pull.y / 26)) {
        sound.tick(500 + s.pull.y * 3, 0.08);
        ctx.buzz(6);
      }
      creak.set(Math.min(0.12, Math.abs(s.pull.y - before) * 0.02));
    },
    up() {
      if (!s.drag) return;
      s.drag = null;
      creak.set(0);
      showAim(false);
      if (s.pull.y < MIN_PULL) return reload();
      s.vel.copy(launchVel());
      net.position.copy(netAt());
      s.phase = "flight";
      rope.visible = true;
      sound.twang();
      ctx.buzz(25);
      ctx.shake(0.12);
    },
    update(dt, time) {
      if (s.phase !== "caught")
        target.position.set(Math.sin(time * 0.6) * 1.9, 1 + Math.sin(time * 1.2) * 0.5, TARGET_Z);
      ctx.medal.rotation.y = Math.sin(time * 1.2) * 0.45;
      run(bulbs, time);
      run(lamps, time * 1.5);
      for (const { wing, side } of wings) wing.rotation.z = side * Math.sin(time * 7) * 0.22;
      if (s.phase === "flight") been.unshift({ at: net.position.clone(), size: net.scale.x });
      else been.length = 0;
      been.length = Math.min(been.length, trail.length * 3);
      trail.forEach((ring, i) => {
        const b = been[i * 3 + 2];
        ring.visible = b !== undefined;
        if (b) {
          ring.position.copy(b.at);
          ring.scale.setScalar(b.size * (1 - i * 0.08));
        }
      });

      if (s.phase === "ready") {
        const from = netAt();
        net.position.copy(from);
        net.rotation.x = -0.5 - s.pull.y * 0.002;
        const aiming = s.drag !== null && s.pull.y >= MIN_PULL;
        showAim(aiming);
        if (aiming) {
          const vel = launchVel();
          const t = (from.z - TARGET_Z) / SPEED;
          s.aim.copy(path(from, vel, t));
          cross.position.copy(s.aim);
          dots.forEach((d, i) =>
            d.position.copy(path(from, vel, (t * (i + 1)) / (dots.length + 6))),
          );
        }
        stretch(bands[0], POST_L, from);
        stretch(bands[1], POST_R, from);
        return;
      }
      stretch(bands[0], POST_L, REST);
      stretch(bands[1], POST_R, REST);
      if (s.phase !== "flight") return;

      const before = net.position.z;
      s.vel.y -= GRAVITY * dt;
      net.position.addScaledVector(s.vel, dt);
      net.rotation.x = 0;
      net.rotation.z += dt * 7;
      net.scale.setScalar(Math.min(2.1, net.scale.x + dt * 2));
      stretch(rope, REST, net.position);
      if (before > TARGET_Z && net.position.z <= TARGET_Z) {
        const off = Math.hypot(
          net.position.x - target.position.x,
          net.position.y - target.position.y,
        );
        if (off < Math.min(MAX_CATCH, CATCH + s.misses * CATCH_PER_MISS)) return caught();
      }
      if (net.position.z < TARGET_Z - 5 || net.position.y < -5) {
        s.misses++;
        ctx.say(s.misses > 1 ? "Missed. Aim a little ahead of it." : "Missed. Pull back again.");
        ctx.miss();
        reload();
      }
      camera.updateMatrixWorld();
    },
  };
};
