import * as THREE from "three";

import { clamp, COLOR, cord, ease, matte, mesh, metal, stretch, TAU, v3 } from "../kit";
import { bulbsAt, cabinet, frameMetal, gold, GREEN, lit, neon, run } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const RAIL_Y = 3.55;
const HIGH = 2.3;
const LOW = -2.05;
const REACH = 1.85;
const PIN_Y = -2.45;
const PIN_SIZE = 0.55;
/** How far off the middle the claw still grips. It grows a little with every miss. */
const GRIP = 0.5;
const GRIP_PER_MISS = 0.1;
const DROP_S = 0.5;
const COOL = new THREE.Color(GREEN);
const HOT = new THREE.Color(0xffd35c);

/** Vault crane: slide the claw along, and let go to grab the pin as it rides past. */
export const crane: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const bulbs = cabinet(scene, "VAULT CRANE");
  const steel = frameMetal();
  const brass = gold();

  // The vault floor: a heap of old coins, and in front of it the cart the pin rides on.
  const heap = metal(0x7a5c26, 0.45);
  const coin = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 28);
  for (let i = 0; i < 26; i++) {
    const c = mesh(coin, heap, scene, -2.1 + (i % 13) * 0.35, -3.55 + (i > 12 ? 0.22 : 0), -0.22);
    c.rotation.set(Math.PI / 2 + Math.sin(i * 7) * 0.7, 0, Math.sin(i * 3) * 0.6);
  }
  mesh(new THREE.BoxGeometry(4.7, 0.1, 0.1), brass, scene, 0, -3.16, 0.1);
  const cart = new THREE.Group();
  scene.add(cart);
  mesh(new THREE.BoxGeometry(1.15, 0.2, 0.4), steel, cart, 0, -3.02, 0.1);
  lit(new THREE.BoxGeometry(1.05, 0.05, 0.02), neon(GREEN), cart, 0, -3.02, 0.31);
  for (const x of [-0.36, 0.36])
    mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 20), brass, cart, x, -3.12, 0.3).rotation.x =
      Math.PI / 2;
  medal.scale.setScalar(PIN_SIZE);
  scene.add(medal);

  // The crane: a trolley on a rail, a cable, and a claw with three fingers.
  mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.8, 14), brass, scene, 0, RAIL_Y, 0.1).rotation.z =
    Math.PI / 2;
  const trolley = new THREE.Group();
  scene.add(trolley);
  mesh(new THREE.BoxGeometry(0.8, 0.32, 0.4), steel, trolley, 0, RAIL_Y, 0.12);
  bulbsAt([v3(-0.25, RAIL_Y, 0.34), v3(0, RAIL_Y, 0.34), v3(0.25, RAIL_Y, 0.34)], trolley);
  const cable = cord(0.03, metal(COLOR.chrome, 0.3), scene);
  const claw = new THREE.Group();
  scene.add(claw);
  mesh(new THREE.CylinderGeometry(0.2, 0.32, 0.3, 28), steel, claw, 0, 0.62, 0);
  const collar = neon(GREEN);
  lit(new THREE.TorusGeometry(0.31, 0.035, 8, 36), collar, claw, 0, 0.5, 0).rotation.x =
    Math.PI / 2;
  const hook = new THREE.CatmullRomCurve3([v3(), v3(0.3, -0.2), v3(0.42, -0.62), v3(0.16, -1.02)]);
  const finger = new THREE.TubeGeometry(hook, 20, 0.07, 12);
  const fingers = [0, 1, 2].map((i) => {
    const arm = new THREE.Group();
    // Two at the sides and one behind, so the pin stays in view.
    arm.rotation.y = [0, Math.PI, Math.PI / 2][i]!;
    claw.add(arm);
    const joint = new THREE.Group();
    joint.position.set(0.22, 0.45, 0);
    arm.add(joint);
    mesh(finger, metal(COLOR.steel, 0.32), joint);
    mesh(new THREE.SphereGeometry(0.1, 16, 12), brass, joint);
    mesh(new THREE.SphereGeometry(0.085, 14, 10), brass, joint, 0.16, -1.02, 0);
    return joint;
  });
  const grip = (open: number) => fingers.forEach((f) => (f.rotation.z = open * 0.55 - 0.08));

  // Where the claw will come down. It turns gold when the pin is about to be under it.
  const beamMat = neon(GREEN, { transparent: true, opacity: 0.16, depthWrite: false });
  const beam = lit(new THREE.PlaneGeometry(0.9, 1), beamMat, scene, 0, 0, -0.3);
  const spotMat = neon(GREEN);
  const spot = lit(new THREE.TorusGeometry(0.62, 0.035, 8, 48), spotMat, scene, 0, -2.88, 0.1);
  spot.rotation.x = Math.PI / 2 - 0.25;

  const s = {
    phase: "aim" as "aim" | "drop" | "lift" | "won",
    held: false,
    want: 0,
    x: 0,
    y: HIGH,
    lean: 0,
    misses: 0,
    clock: Math.random() * TAU,
    /** The pin would be under the claw if it dropped now. */
    ready: false,
  };
  const pinAt = (clock: number) => Math.sin(clock * 0.8) * 1.35;
  const reach = () => GRIP + s.misses * GRIP_PER_MISS;
  const motor = ctx.loop({ freq: 70, osc: "sawtooth" });
  let open = 1;
  let riding = true;
  grip(open);

  function drop() {
    s.phase = "drop";
    sound.whoosh();
    ctx.tween(
      DROP_S,
      (t) => (s.y = HIGH + (LOW - HIGH) * ease.inOut(t)),
      () => {
        const off = medal.position.x - s.x;
        const got = Math.abs(off) < reach();
        sound.clunk();
        ctx.buzz(got ? [20, 30, 40] : 25);
        ctx.shake(0.08);
        riding = !got;
        ctx.tween(0.22, (t) => (open = 1 - t * (got ? 0.72 : 1)));
        ctx.after(0.3, () => lift(got, off));
      },
    );
  }
  function lift(got: boolean, off: number) {
    s.phase = "lift";
    if (got) ctx.say("Got it!");
    else {
      s.misses++;
      sound.wrong();
      ctx.say(
        Math.abs(off) < 1
          ? "So close! Let go a little earlier."
          : "Missed. Wait for the gold light.",
      );
      ctx.miss();
    }
    const from = medal.position.x;
    ctx.tween(
      0.8,
      (t) => {
        s.y = LOW + (HIGH - LOW) * ease.inOut(t);
        if (got) medal.position.set(from + (s.x - from) * ease.out(t), s.y + PIN_Y - LOW, 0.1);
      },
      () => {
        if (!got) {
          s.phase = "aim";
          ctx.tween(0.2, (t) => (open = t));
          return;
        }
        s.phase = "won";
        ctx.tween(0.2, (t) => (open = 0.28 + t * 0.72));
        present(ctx, v3(0, 0.2, 2));
      },
    );
  }

  const aim = (p: { x: number; y: number }) => {
    const at = ctx.hit(p);
    if (at) s.want = clamp(at.x, -REACH, REACH);
  };
  return {
    state: s,
    down(p) {
      if (s.phase !== "aim") return;
      s.held = true;
      aim(p);
      sound.click();
    },
    move(p) {
      if (s.held) aim(p);
    },
    up() {
      if (!s.held) return;
      s.held = false;
      drop();
    },
    update(dt, time) {
      run(bulbs, time);
      s.clock += dt;
      const before = s.x;
      s.x += (s.want - s.x) * (1 - Math.exp(-dt * 13));
      const speed = (s.x - before) / dt;
      s.lean += (clamp(speed * 0.05, -0.35, 0.35) - s.lean) * (1 - Math.exp(-dt * 8));
      motor.set(s.phase === "won" ? 0 : Math.min(0.05, Math.abs(speed) * 0.02));

      const rides = pinAt(s.clock);
      cart.position.x = rides;
      if (riding) {
        medal.position.set(rides, PIN_Y - 0.06, 0.1);
        medal.rotation.y = Math.sin(time * 1.6) * 0.35;
      }
      s.ready = s.phase === "aim" && Math.abs(pinAt(s.clock + DROP_S) - s.x) < reach() * 0.75;
      for (const m of [beamMat, spotMat, collar]) m.color.copy(s.ready ? HOT : COOL);
      beamMat.opacity = s.ready ? 0.34 : 0.14;

      trolley.position.x = s.x;
      claw.position.set(s.x, s.y, 0.1);
      claw.rotation.z = -s.lean;
      grip(open);
      stretch(cable, v3(s.x, RAIL_Y - 0.1, 0.1), v3(s.x, s.y + 0.75, 0.1));
      beam.visible = spot.visible = s.phase === "aim" || s.phase === "drop";
      const top = s.y - 0.5;
      beam.position.set(s.x, (top - 2.95) / 2, -0.3);
      beam.scale.y = Math.max(0.01, top + 2.95);
      spot.position.x = s.x;
    },
  };
};
