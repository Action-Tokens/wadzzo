import * as THREE from "three";

import {
  clamp,
  COLOR,
  ease,
  FONT,
  matte,
  mesh,
  metal,
  painted,
  rand,
  shortTurn,
  TAU,
  v3,
} from "../kit";
import {
  bulbsAt,
  circle,
  frameMetal,
  gold,
  GREEN,
  lit,
  neon,
  nightGreen,
  rays,
  run,
  sign,
} from "../lights";
import type { Point } from "../stage";
import type { Game } from "../types";

const DIAL = v3(0, -0.75, 0.62);
/** How long to hold still on a number, and how close counts (the dial has 100 marks). */
const HOLD_S = 0.55;
const CLOSE = 2.5;
const NUMBERS = 3;
const COOL = new THREE.Color(GREEN);
const HOT = new THREE.Color(0xffc94d);

const APART = 20;
/**
 * Three numbers at least `APART` from each other and from 0, where the dial starts. The room left
 * over on the dial is shared out between them, so there is always an answer (picking at random
 * until three fit could go on for ever).
 */
export function pickNumbers(): number[] {
  const spare = 100 - APART * (NUMBERS + 1);
  const shifts = Array.from({ length: NUMBERS }, () => Math.floor(rand(0, spare + 1))).sort(
    (a, b) => a - b,
  );
  const numbers = shifts.map((shift, i) => APART * (i + 1) + shift);
  // In any order.
  for (let i = numbers.length - 1; i > 0; i--) {
    const k = Math.floor(rand(0, i + 1));
    [numbers[i], numbers[k]] = [numbers[k]!, numbers[i]!];
  }
  return numbers;
}

/** Safe cracker: turn the dial, feel for three numbers, and the door swings open. */
export const safe: Game = (ctx) => {
  const { scene, sound } = ctx;
  ctx.frame(6.7, 10.4, v3(0, 0.6, 0), 0, 30);
  const gun = frameMetal();
  const brass = gold();

  // The wall with its round hole (not over a live camera: the safe hangs in the air there).
  if (!ctx.seeThrough) {
    const wall = new THREE.Shape([
      new THREE.Vector2(-9, -12),
      new THREE.Vector2(9, -12),
      new THREE.Vector2(9, 12),
      new THREE.Vector2(-9, 12),
    ]);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 2.62, 0, TAU, true);
    wall.holes.push(hole);
    mesh(new THREE.ShapeGeometry(wall, 72), matte(0x1a201f), scene);
  }
  mesh(new THREE.TorusGeometry(2.82, 0.26, 18, 120), gun, scene, 0, 0, 0.05);
  // The neon round the door turns gold as the dial nears a number.
  const ringLight = neon(GREEN);
  lit(new THREE.TorusGeometry(3.06, 0.045, 8, 140), ringLight, scene, 0, 0, 0.14);
  const bulbs = [
    ...bulbsAt(circle(30, 2.82, 0.3), scene, 0.055),
    ...sign("SAFE CRACKER", scene, 4.4, 3.72, 0.1),
  ];
  // Inside: gold light, for when the door swings open.
  const vault = painted(512, 512, (g) => {
    const fill = g.createRadialGradient(256, 256, 10, 256, 256, 260);
    fill.addColorStop(0, "#ffe7a3");
    fill.addColorStop(0.45, "#c98a2b");
    fill.addColorStop(1, "#2a1606");
    g.fillStyle = fill;
    g.fillRect(0, 0, 512, 512);
  });
  const barrel = mesh(
    new THREE.CylinderGeometry(2.6, 2.6, 1.4, 72, 1, true),
    metal(COLOR.gunmetal, 0.5, { side: THREE.BackSide }),
    scene,
    0,
    0,
    -0.7,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.castShadow = false;
  mesh(new THREE.CircleGeometry(2.6, 72), neon(0xffffff, { map: vault }), scene, 0, 0, -1.35);
  const { medal } = ctx;
  medal.scale.setScalar(1.25);
  medal.position.z = -0.9;
  scene.add(medal);
  const lamp = new THREE.PointLight(0xffe2b0, 0, 8);
  lamp.position.set(0, 1.2, -0.1);
  scene.add(lamp);

  // The door, hung on its left edge.
  const hinge = new THREE.Group();
  hinge.position.set(-2.55, 0, 0.15);
  scene.add(hinge);
  const door = new THREE.Group();
  door.position.x = 2.55;
  hinge.add(door);
  mesh(new THREE.CylinderGeometry(2.55, 2.55, 0.42, 96), gun, door).rotation.x = Math.PI / 2;
  const front = painted(1024, 1024, (g) => {
    nightGreen(g, 1024, 1024, 512, 512);
    rays(g, 512, 660, 1100);
  });
  mesh(
    new THREE.CircleGeometry(2.42, 96),
    new THREE.MeshStandardMaterial({ map: front, roughness: 0.9, envMapIntensity: 0.4 }),
    door,
    0,
    0,
    0.215,
  );
  mesh(new THREE.TorusGeometry(2.42, 0.06, 12, 120), brass, door, 0, 0, 0.22);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) * TAU) / 12;
    mesh(
      new THREE.SphereGeometry(0.07, 14, 10),
      brass,
      door,
      Math.cos(a) * 2.2,
      Math.sin(a) * 2.2,
      0.23,
    );
  }
  for (const y of [-1.3, 1.3])
    mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.7, 20), gun, scene, -2.62, y, 0.28);
  const bolts = [-0.5, 0, 0.5].map((a) => {
    const b = mesh(new THREE.BoxGeometry(0.8, 0.24, 0.22), brass, door);
    b.position.set(Math.cos(a) * 2.4, Math.sin(a) * 2.4, -0.05);
    b.rotation.z = a;
    return { b, a };
  });

  // The dial.
  const marks = painted(512, 512, (g) => {
    g.translate(256, 256);
    g.fillStyle = "#071513";
    g.beginPath();
    g.arc(0, 0, 256, 0, TAU);
    g.fill();
    g.strokeStyle = g.fillStyle = "#ffe2a0";
    g.font = `600 38px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let i = 0; i < 100; i++) {
      g.save();
      g.rotate((-i * TAU) / 100);
      g.lineWidth = i % 5 ? 2 : 5;
      g.beginPath();
      g.moveTo(0, -250);
      g.lineTo(0, i % 5 ? -230 : -218);
      g.stroke();
      if (i % 10 === 0) g.fillText(String(i), 0, -188);
      g.restore();
    }
  });
  const dial = new THREE.Group();
  dial.position.set(DIAL.x, DIAL.y, DIAL.z - 0.15);
  door.add(dial);
  mesh(new THREE.CylinderGeometry(1.5, 1.6, 0.22, 96), brass, dial, 0, 0, -0.14).rotation.x =
    Math.PI / 2;
  mesh(
    new THREE.CircleGeometry(1.42, 96),
    new THREE.MeshStandardMaterial({ map: marks, roughness: 0.8, envMapIntensity: 0.5 }),
    dial,
  );
  mesh(new THREE.CylinderGeometry(0.66, 0.74, 0.5, 72), gun, dial, 0, 0, 0.24).rotation.x =
    Math.PI / 2;
  for (let i = 0; i < 36; i++) {
    const a = (i * TAU) / 36;
    const x = Math.cos(a) * 0.7;
    mesh(
      new THREE.BoxGeometry(0.055, 0.09, 0.46),
      brass,
      dial,
      x,
      Math.sin(a) * 0.7,
      0.24,
    ).rotation.z = a;
  }
  lit(new THREE.TorusGeometry(0.62, 0.025, 8, 64), neon(GREEN), dial, 0, 0, 0.5);
  lit(new THREE.SphereGeometry(0.09, 16, 12), neon(0xffe2a0), dial, 0, 0.42, 0.52);
  const pointer = mesh(
    new THREE.ConeGeometry(0.11, 0.28, 3),
    neon(0xffe2a0),
    door,
    0,
    DIAL.y + 1.72,
    0.34,
  );
  pointer.rotation.z = Math.PI;

  // The little screen: its line jumps as the dial nears the number.
  const canvas = Object.assign(document.createElement("canvas"), { width: 512, height: 160 });
  const g = canvas.getContext("2d")!;
  const screen = new THREE.CanvasTexture(canvas);
  screen.colorSpace = THREE.SRGBColorSpace;
  mesh(new THREE.BoxGeometry(2.7, 0.96, 0.16), gun, door, 0, 1.45, 0.25);
  mesh(new THREE.BoxGeometry(2.6, 0.88, 0.16), brass, door, 0, 1.45, 0.253);
  mesh(
    new THREE.PlaneGeometry(2.5, 0.78),
    new THREE.MeshBasicMaterial({ map: screen }),
    door,
    0,
    1.45,
    0.335,
  );
  const lights = [-0.42, 0, 0.42].map((x) => {
    const m = neon(0x1b3a30);
    mesh(new THREE.TorusGeometry(0.13, 0.03, 8, 28), brass, door, x, 2.12, 0.27);
    lit(new THREE.SphereGeometry(0.11, 20, 14), m, door, x, 2.12, 0.27);
    return m;
  });

  const secret = pickNumbers();
  const s = {
    secret,
    /** Which way each number is reached: 1 = right. */
    turn: [1, -1, 1],
    angle: 0,
    found: 0,
    hold: 0,
    last: 0,
    warm: 0,
    prev: null as number | null,
    open: false,
    number: 0,
    /** The middle of the dial on the canvas. */
    centre: () => ctx.project(DIAL),
  };
  const numberAt = (a: number) => ((Math.round((a / TAU) * 100) % 100) + 100) % 100;
  const hum = ctx.loop({ freq: 55, osc: "triangle" });
  ctx.progress(0, NUMBERS);
  ctx.say("Turn right to begin.");

  const angleOf = (p: Point) => {
    const c = s.centre();
    return Math.atan2(p.y - c.y, p.x - c.x);
  };

  function unlock() {
    s.open = true;
    hum.set(0);
    ctx.say("It's open!");
    ctx.tween(
      0.5,
      (t) =>
        bolts.forEach(({ b, a }) => {
          const r = 2.4 - ease.inOut(t) * 0.5;
          b.position.set(Math.cos(a) * r, Math.sin(a) * r, -0.05);
        }),
      () => {
        sound.clunk();
        ctx.shake(0.1);
        ctx.buzz(60);
        sound.whoosh();
        ctx.tween(
          1.4,
          (t) => {
            hinge.rotation.y = -ease.inOut(t) * 2;
            lamp.intensity = t * 14;
            medal.position.z = -0.9 + ease.inOut(t) * 1.6;
            medal.rotation.y = (1 - ease.out(t)) * -1.2;
          },
          ctx.win,
        );
      },
    );
  }

  function drawScreen(time: number) {
    g.fillStyle = "#06100b";
    g.fillRect(0, 0, 512, 160);
    g.strokeStyle = s.warm > 0.9 ? "#d9ffe6" : "#58e08a";
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= 512; x += 4) {
      const bump = Math.exp(-(((x - 256) / 46) ** 2)) * s.warm ** 3 * 68;
      g.lineTo(x, 90 + bump * Math.sin(x * 0.19 + time * 22) + (Math.random() - 0.5) * 5);
    }
    g.stroke();
    g.fillStyle = "#8fbfa0";
    g.font = `600 30px ${FONT}`;
    g.textAlign = "left";
    g.fillText(
      s.open ? "OPEN" : (s.turn[s.found] ?? 1) > 0 ? "TURN RIGHT  →" : "←  TURN LEFT",
      14,
      34,
    );
    g.textAlign = "right";
    g.fillText(String(s.number).padStart(2, "0"), 498, 34);
    screen.needsUpdate = true;
  }

  return {
    state: s,
    down(p) {
      s.prev = angleOf(p);
    },
    move(p) {
      if (s.prev === null || s.open) return;
      const a = angleOf(p);
      const d = shortTurn(a - s.prev);
      s.prev = a;
      s.angle += d;
      if (Math.abs(d) > 0.002) s.last = Math.sign(d);
      const n = numberAt(s.angle);
      if (n !== s.number) {
        s.number = n;
        const w = s.warm ** 2;
        sound.tick(2900 - w * 1700, 0.06 + w * 0.2);
        ctx.buzz(w > 0.7 ? 12 : 3);
      }
    },
    up() {
      s.prev = null;
    },
    update(dt, time) {
      run(bulbs, time);
      ringLight.color.lerpColors(COOL, HOT, s.open ? 0 : s.warm ** 2);
      if (!s.open) {
        const at = ((((s.angle / TAU) * 100) % 100) + 100) % 100;
        const raw = Math.abs(at - s.secret[s.found]!);
        const off = Math.min(raw, 100 - raw);
        const rightWay = s.last === s.turn[s.found];
        s.warm = clamp(1 - off / 22, 0, 1) * (rightWay ? 1 : 0.25);
        s.hold = off <= CLOSE && rightWay ? s.hold + dt : 0;
        hum.set(s.warm ** 3 * 0.12 + (s.hold ? 0.05 : 0));
        if (s.hold >= HOLD_S) {
          s.hold = 0;
          const m = lights[s.found]!;
          m.color.set(GREEN);
          s.found++;
          sound.clunk();
          ctx.buzz([15, 30, 50]);
          ctx.shake(0.07);
          ctx.particles.emit(DIAL.clone().add(v3(0, 1.7, 0.2)), {
            count: 16,
            color: COLOR.brass,
            speed: 2,
            size: 0.035,
          });
          ctx.progress(s.found, NUMBERS);
          if (s.found === NUMBERS) unlock();
          else ctx.say(s.turn[s.found]! > 0 ? "Good. Now turn right." : "Good. Now turn left.");
        }
      }
      dial.rotation.z = -s.angle;
      pointer.position.y =
        DIAL.y + 1.72 - (s.hold ? Math.sin((s.hold / HOLD_S) * Math.PI) * 0.08 : 0);
      drawScreen(time);
    },
  };
};
