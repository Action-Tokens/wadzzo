import * as THREE from "three";

import { clamp, COLOR, matte, mesh, painted, rand, TAU, v3 } from "../kit";
import { cabinet, frameMetal, gold, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const HUB = v3(0, 2.05, 0);
const WHEEL = 1.25;
const SIZE = 0.8;
const REST = v3(0, -1.9, 0.05);
/** The pin's height when it touches the wheel, right under it. */
const TOUCH = WHEEL + SIZE;
/** Seconds on the wheel to shine, to overheat, and to cool down again. */
const SHINE = 4.2;
const HEAT = 2.7;
const COOLING = 1.7;
const LAMPS = 5;
const COLD = new THREE.Color(0xffc94d);
const RED = new THREE.Color(0xff3b1f);

/** Polishing wheel: hold the dull pin against the wheel, and back off before it overheats. */
export const polish: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "POLISHING WHEEL");
  const steel = frameMetal();
  const brass = gold();

  const wheel = new THREE.Group();
  wheel.position.copy(HUB);
  scene.add(wheel);
  mesh(new THREE.CylinderGeometry(WHEEL, WHEEL, 0.4, 72), matte(0xd9c29a), wheel).rotation.x =
    Math.PI / 2;
  // Folds in the cloth, so it is seen turning.
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    const fold = lit(
      new THREE.PlaneGeometry(0.05, 0.62),
      neon(0xa08758),
      wheel,
      Math.cos(a) * 0.85,
      Math.sin(a) * 0.85,
      0.21,
    );
    fold.rotation.z = a - Math.PI / 2 + 0.35;
  }
  mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 40), steel, wheel).rotation.x = Math.PI / 2;
  mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.62, 24), brass, wheel).rotation.x = Math.PI / 2;
  mesh(new THREE.BoxGeometry(0.3, 2, 0.2), steel, scene, 0, 3, -0.35);

  // Heat, as a bar at the side.
  mesh(new THREE.BoxGeometry(0.34, 3.3, 0.2), steel, scene, 2.05, -1.9, -0.2);
  const heatMat = neon(0xffc94d);
  const heatBar = lit(new THREE.PlaneGeometry(0.2, 1), heatMat, scene, 2.05, 0, -0.08);
  lit(new THREE.PlaneGeometry(0.34, 0.05), neon(0xff6b5e), scene, 2.05, -0.72, -0.07);

  const pin = new THREE.Group();
  pin.position.copy(REST);
  scene.add(pin);
  medal.scale.setScalar(SIZE);
  pin.add(medal);
  const dirt = painted(256, 256, (g) => {
    g.fillStyle = "#4a4032";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = ["rgba(98,118,86,.5)", "rgba(40,32,22,.5)", "rgba(120,92,56,.4)"][i % 3]!;
      g.beginPath();
      g.arc(rand(0, 256), rand(0, 256), rand(1, 11), 0, 7);
      g.fill();
    }
  });
  const dirtMat = new THREE.MeshStandardMaterial({
    map: dirt,
    transparent: true,
    opacity: 0.96,
    roughness: 1,
  });
  const cover = lit(new THREE.CircleGeometry(SIZE + 0.02, 64), dirtMat, pin, 0, 0, 0.16);
  const glowMat = neon(0xff3b1f, { transparent: true, opacity: 0, depthWrite: false });
  lit(new THREE.RingGeometry(SIZE - 0.02, SIZE + 0.16, 64), glowMat, pin, 0, 0, 0.17);

  const s = {
    phase: "work" as "work" | "hot" | "won",
    held: false,
    x: REST.x,
    y: REST.y,
    heat: 0,
    shine: 0,
    touching: false,
    misses: 0,
    spot: () => ctx.project(pin.position),
    wheel: () => ctx.project(HUB),
  };
  const want = REST.clone();
  const grab = v3();
  const grind = ctx.loop({ freq: 1900, q: 0.8 });
  const hum = ctx.loop({ freq: 75, osc: "sawtooth" });
  let lamps = 0;
  let sparks = 0;
  ctx.progress(0, LAMPS);
  ctx.say("Drag the pin up to the wheel.");
  return {
    state: s,
    down(p) {
      const at = s.phase === "work" ? ctx.hit(p, 0.05) : null;
      if (!at || Math.hypot(at.x - s.x, at.y - s.y) > 1.3) return;
      s.held = true;
      grab.set(s.x - at.x, s.y - at.y, 0);
    },
    move(p) {
      const at = s.held ? ctx.hit(p, 0.05) : null;
      if (at) want.set(clamp(at.x + grab.x, -1.5, 1.5), clamp(at.y + grab.y, -2.9, 2.5), 0);
    },
    up() {
      s.held = false;
      want.copy(REST);
    },
    update(dt, time) {
      run(bulbs, time);
      wheel.rotation.z -= dt * (s.touching ? 9 : 12);
      hum.set(s.phase === "won" ? 0 : 0.02);
      if (s.phase === "won") return grind.set(0);
      const k = 1 - Math.exp(-dt * 14);
      s.x += (want.x - s.x) * k;
      s.y += (want.y - s.y) * k;
      // The wheel is solid: the pin rests against it.
      const [dx, dy] = [s.x - HUB.x, s.y - HUB.y];
      const d = Math.hypot(dx, dy) || 1e-4;
      if (d < TOUCH) {
        s.x = HUB.x + (dx / d) * TOUCH;
        s.y = Math.min(HUB.y - 0.4, HUB.y + (dy / d) * TOUCH);
      }
      s.touching = s.phase === "work" && s.held && d < TOUCH + 0.06;
      s.heat = clamp(s.heat + (s.touching ? dt / (HEAT + s.misses * 0.25) : -dt / COOLING), 0, 1);
      if (s.touching) {
        s.shine = Math.min(1, s.shine + dt / SHINE);
        sparks += dt;
        if (sparks > 0.03) {
          sparks = 0;
          const a = Math.atan2(s.y - HUB.y, s.x - HUB.x);
          ctx.particles.emit(v3(HUB.x + Math.cos(a) * WHEEL, HUB.y + Math.sin(a) * WHEEL, 0.25), {
            count: 2,
            color: s.heat > 0.7 ? 0xff7a3c : 0xffe2a0,
            speed: 4,
            size: 0.045,
            life: 0.5,
          });
          ctx.buzz(4);
        }
      }
      grind.set(s.touching ? 0.07 + s.heat * 0.05 : 0);
      const on = Math.min(LAMPS, Math.floor(s.shine * LAMPS + 1e-6));
      if (on > lamps) {
        lamps = on;
        ctx.progress(on, LAMPS);
        if (on === 1) ctx.say("It's starting to shine.");
      }
      if (s.heat > 0.7 && s.heat < 0.76 && s.touching) ctx.say("Hot! Pull it back to cool down.");
      if (s.heat >= 1) {
        s.phase = "hot";
        s.held = false;
        want.copy(REST);
        s.misses++;
        s.shine = Math.max(0, s.shine - 0.5);
        lamps = Math.floor(s.shine * LAMPS + 1e-6);
        ctx.progress(lamps, LAMPS);
        sound.wrong();
        ctx.buzz([30, 30, 30]);
        ctx.say("Too hot! Let it cool down.");
        ctx.miss();
        ctx.after(COOLING * 0.75, () => {
          s.phase = "work";
          ctx.say("Go again, in short goes.");
        });
      }
      dirtMat.opacity = 0.96 * (1 - s.shine);
      glowMat.opacity = Math.max(0, s.heat - 0.35);
      heatMat.color.copy(COLD).lerp(RED, s.heat);
      heatBar.scale.y = Math.max(0.01, s.heat * 3.1);
      heatBar.position.y = -3.45 + (s.heat * 3.1) / 2;
      pin.position.set(s.x, s.y, 0.05);
      if (s.shine >= 1) {
        s.phase = "won";
        cover.visible = false;
        glowMat.opacity = 0;
        ctx.say("Like new!");
        sound.clunk();
        ctx.buzz([20, 30, 50]);
        ctx.particles.emit(pin.position.clone().setZ(0.4), {
          count: 40,
          color: COLOR.lime,
          speed: 3,
        });
        ctx.after(0.3, () => {
          scene.attach(medal);
          present(ctx, v3(0, 0.3, 2), 1.4);
        });
      }
    },
  };
};
