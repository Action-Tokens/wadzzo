import * as THREE from "three";

import { COLOR, ease, matte, mesh, metal, painted, TAU, v3 } from "../kit";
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
import { present } from "../present";
import type { Game } from "../types";

const STRIKES = 3;
const LINE = 1.5;
const START = 2.75;
const END = 1.02;
/** How far off the gold line still counts. It grows a little with every miss. */
const CLOSE = 0.2;
const CLOSE_PER_MISS = 0.04;
/** Seconds for the ring to close: a little quicker after each clean strike. */
const CLOSING = [1.7, 1.5, 1.35];
const COOL = new THREE.Color(GREEN);
const HOT = new THREE.Color(0xffffff);
const MISSED = new THREE.Color(0xff6b5e);

/** The mint: tap as the ring of light closes onto the gold line, three times, to strike the pin. */
export const mint: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.5, 9, v3(0, 0.6, 0), 0, 30);
  if (!ctx.seeThrough) mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
  const steel = frameMetal();
  const brass = gold();

  // The press: a round green plate in a dark ring.
  const plate = painted(1024, 1024, (g) => {
    nightGreen(g, 1024, 1024, 512, 512);
    rays(g, 512, 512, 800);
  });
  mesh(
    new THREE.CircleGeometry(2.75, 96),
    new THREE.MeshStandardMaterial({ map: plate, roughness: 1, envMapIntensity: 0.4 }),
    scene,
    0,
    0,
    -0.3,
  );
  mesh(new THREE.CylinderGeometry(2.8, 2.8, 0.3, 96), steel, scene, 0, 0, -0.47).rotation.x =
    Math.PI / 2;
  mesh(new THREE.TorusGeometry(2.88, 0.22, 18, 120), steel, scene, 0, 0, -0.1);
  const edge = neon(GREEN);
  lit(new THREE.TorusGeometry(3.08, 0.045, 8, 140), edge, scene, 0, 0, 0);
  const bulbs = [
    ...bulbsAt(circle(30, 2.88, 0.12), scene),
    ...sign("THE MINT", scene, 4.2, 3.72, 0),
  ];

  // Four stamps that punch in together on every strike.
  const stamps = [0, 1, 2, 3].map((i) => {
    const arm = new THREE.Group();
    arm.rotation.z = (i * TAU) / 4 + TAU / 8;
    scene.add(arm);
    const stamp = new THREE.Group();
    stamp.position.x = 2.25;
    arm.add(stamp);
    mesh(new THREE.BoxGeometry(0.7, 0.42, 0.3), steel, stamp, 0.1, 0, 0);
    mesh(new THREE.BoxGeometry(0.12, 0.5, 0.34), brass, stamp, -0.28, 0, 0);
    lit(new THREE.BoxGeometry(0.05, 0.34, 0.02), neon(0xffd98a), stamp, -0.12, 0, 0.17);
    lit(new THREE.BoxGeometry(0.3, 0.05, 0.02), neon(GREEN), stamp, 0.15, 0, 0.17);
    return stamp;
  });

  // The pin, under a blank gold coin that wears away as it is struck.
  scene.add(medal);
  const blankMat = metal(COLOR.gold, 0.4, { transparent: true });
  const blank = mesh(new THREE.CircleGeometry(0.94, 64), blankMat, scene, 0, 0, 0.19);

  const line = neon(0xffc94d);
  lit(new THREE.TorusGeometry(LINE, 0.05, 10, 110), line, scene, 0, 0, 0.2);
  const zone = neon(0xffc94d, { transparent: true, opacity: 0.2, depthWrite: false });
  lit(new THREE.RingGeometry(LINE - CLOSE, LINE + CLOSE, 96), zone, scene, 0, 0, 0.18);
  const lightMat = neon(GREEN, { transparent: true });
  const light = lit(new THREE.TorusGeometry(1, 0.045, 10, 110), lightMat, scene, 0, 0, 0.24);
  const flashMat = neon(0xd9ffe8, { transparent: true, opacity: 0, depthWrite: false });
  const flash = lit(new THREE.CircleGeometry(1.5, 64), flashMat, scene, 0, 0, 0.3);

  const s = {
    phase: "closing" as "closing" | "rest" | "won",
    clock: 0,
    r: START,
    done: 0,
    misses: 0,
    /** A tap now is a clean strike. */
    good: false,
  };
  const close = () => CLOSE + s.misses * CLOSE_PER_MISS;
  ctx.progress(0, STRIKES);
  ctx.say("Tap when the ring meets the gold line.");
  const again = (seconds: number) => {
    s.phase = "rest";
    ctx.after(seconds, () => {
      s.phase = "closing";
      s.clock = 0;
    });
  };
  function missed(text: string) {
    s.misses++;
    sound.wrong();
    ctx.buzz(15);
    ctx.say(text);
    lightMat.color.copy(MISSED);
    ctx.miss();
    again(0.55);
  }
  function struck() {
    s.done++;
    ctx.progress(s.done, STRIKES);
    sound.clunk();
    sound.tick(1900, 0.25);
    ctx.buzz([30, 20, 50]);
    ctx.shake(0.22);
    ctx.particles.emit(v3(0, 0, 0.5), { count: 34, color: 0xffd98a, speed: 5, size: 0.05 });
    ctx.tween(0.32, (t) => {
      const punch = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      stamps.forEach((p) => (p.position.x = 2.25 - punch * 0.5));
      flashMat.opacity = (1 - ease.out(t)) * 0.8;
      flash.scale.setScalar(0.7 + ease.out(t) * 0.9);
      medal.scale.setScalar(1 - punch * 0.08);
    });
    const from = blankMat.opacity;
    ctx.tween(0.4, (t) => (blankMat.opacity = from + (1 - s.done / STRIKES - from) * t));
    if (s.done < STRIKES) {
      ctx.say(s.done === 1 ? "Clean strike! Two more." : "Clean strike! One more.");
      again(0.6);
      return;
    }
    s.phase = "won";
    light.visible = false;
    ctx.say("Freshly minted!");
    ctx.after(0.45, () => {
      blank.visible = false;
      present(ctx, v3(0, 0, 1.8), 1.4);
    });
  }

  return {
    state: s,
    down() {
      if (s.phase !== "closing") return;
      // A tap while the ring has hardly started is a slip, not a try.
      if (s.r > START - 0.35) return;
      if (Math.abs(s.r - LINE) < close()) struck();
      else
        missed(s.r > LINE ? "Too early. Wait for the gold line." : "Too late. Tap a bit sooner.");
    },
    update(dt, time) {
      run(bulbs, time);
      if (s.phase === "won") return;
      if (s.phase === "closing") {
        s.clock += dt;
        const t = s.clock / CLOSING[Math.min(s.done, CLOSING.length - 1)]!;
        s.r = START + (END - START) * t;
        if (t >= 1) {
          // Nobody tapped: it simply starts again.
          s.clock = 0;
          s.r = START;
        }
        s.good = Math.abs(s.r - LINE) < close();
        lightMat.color.copy(s.good ? HOT : COOL);
        lightMat.opacity = Math.min(1, t * 5);
        zone.opacity = s.good ? 0.55 : 0.2;
        edge.color.setHex(s.good ? 0xffc94d : GREEN);
      } else {
        s.good = false;
        zone.opacity = 0.2;
        lightMat.opacity = Math.max(0, lightMat.opacity - dt * 2.5);
      }
      light.scale.set(s.r, s.r, 1);
    },
  };
};
