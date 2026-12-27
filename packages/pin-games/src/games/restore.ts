import * as THREE from "three";

import { COLOR, ease, mesh, rand, TAU, v3 } from "../kit";
import { cabinet, frameMetal, gold, GREEN, lit, neon, run, wall } from "../lights";
import { present } from "../present";
import type { Game } from "../types";

const R = 1.6;
const HOME = v3(0, 1.45, 0);
const SMALL = 0.8;
const CLOSE = 0.75;
/** Where the pieces lie at the start. */
const LYING = [v3(-1.5, -1.45), v3(0.05, -1.55), v3(1.5, -1.45), v3(-0.95, -3.05), v3(0.95, -3.05)];

/** Restoration: drag the broken pieces back to their places in the ring. */
export const restore: Game = (ctx) => {
  const { scene, sound, medal } = ctx;
  ctx.frame(6.6, 10.6, v3(0, 0.45, 0), 4, 30);
  if (!ctx.seeThrough) wall(scene);
  const bulbs = cabinet(scene, "RESTORATION");

  mesh(new THREE.TorusGeometry(R + 0.12, 0.11, 16, 100), gold(), scene, HOME.x, HOME.y, -0.1);
  const ringMat = neon(GREEN);
  lit(new THREE.TorusGeometry(R + 0.26, 0.03, 8, 110), ringMat, scene, HOME.x, HOME.y, -0.1);
  lit(new THREE.CircleGeometry(R + 0.05, 80), neon(0x04130f), scene, HOME.x, HOME.y, -0.3);
  mesh(new THREE.BoxGeometry(4.7, 0.1, 0.3), frameMetal(), scene, 0, -0.55, -0.3);

  // Five uneven wedges with a jagged inner corner each, together the whole picture.
  const turn = rand(0, TAU);
  const cuts = [0, 1, 2, 3, 4].map((i) => turn + ((i + rand(-0.14, 0.14)) * TAU) / 5);
  const middle = [rand(-0.3, 0.3), rand(-0.3, 0.3)] as const;
  const joints = cuts.map((a) => {
    const side = rand(-0.17, 0.17);
    const r = R * 0.55;
    return [Math.cos(a) * r - Math.sin(a) * side, Math.sin(a) * r + Math.cos(a) * side] as const;
  });
  const picture = new THREE.MeshStandardMaterial({ map: ctx.face, roughness: 0.6 });
  const edge = neon(COLOR.brass);
  // A faint copy of the picture shows where each piece goes.
  const ghost = neon(0xffffff, {
    map: ctx.face,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  lit(new THREE.CircleGeometry(R, 80), ghost, scene, HOME.x, HOME.y, -0.29);
  const lying = [...LYING].sort(() => Math.random() - 0.5);
  const pieces = cuts.map((from, i) => {
    const to = cuts[(i + 1) % 5]! + (i === 4 ? TAU : 0);
    const shape = new THREE.Shape();
    shape.moveTo(...middle).lineTo(...joints[i]!);
    shape.absarc(0, 0, R, from, to, false);
    shape.lineTo(...joints[(i + 1) % 5]!);
    // The group sits on the piece's own middle, so it is held and laid by that.
    const half = (from + to) / 2;
    const own = v3(Math.cos(half) * R * 0.6, Math.sin(half) * R * 0.6);
    const g = new THREE.Group();
    const body = new THREE.ExtrudeGeometry(shape, {
      depth: 0.14,
      bevelSize: 0.035,
      bevelThickness: 0.015,
      curveSegments: 28,
    });
    mesh(body, edge, g, -own.x, -own.y, -0.08);
    const front = new THREE.ShapeGeometry(shape, 28);
    const at = front.getAttribute("position");
    const uv = front.getAttribute("uv") as THREE.BufferAttribute;
    for (let k = 0; k < at.count; k++)
      uv.setXY(k, at.getX(k) / R / 2 + 0.5, at.getY(k) / R / 2 + 0.5);
    mesh(front, picture, g, -own.x, -own.y, 0.085);
    const glow = neon(GREEN, { transparent: true, opacity: 0.13, depthWrite: false });
    lit(front, glow, scene, HOME.x, HOME.y, -0.28);
    g.position.copy(lying[i]!);
    g.scale.setScalar(SMALL);
    scene.add(g);
    return { g, glow, lying: lying[i]!, place: own.add(HOME), done: false };
  });

  const s = {
    held: -1,
    done: 0,
    won: false,
    spot: (i: number) => ctx.project(pieces[i]!.g.position),
    place: (i: number) => ctx.project(pieces[i]!.place),
  };
  const grab = v3();
  ctx.progress(0, 5);
  ctx.say("Drag a piece to where it belongs.");
  return {
    state: s,
    down(p) {
      const at = s.won ? null : ctx.hit(p, 0.1);
      if (!at) return;
      const far = pieces.map((o) =>
        o.done ? 99 : Math.hypot(o.g.position.x - at.x, o.g.position.y - at.y),
      );
      const i = far.indexOf(Math.min(...far));
      if (far[i]! > 1) return;
      s.held = i;
      grab.copy(pieces[i]!.g.position).sub(at).setZ(0);
      sound.click();
      const { g } = pieces[i]!;
      ctx.tween(0.12, (t) => {
        if (s.held === i) g.scale.setScalar(SMALL + (1 - SMALL) * t);
      });
    },
    move(p) {
      const at = s.held < 0 ? null : ctx.hit(p, 0.1);
      if (at) pieces[s.held]!.g.position.set(at.x + grab.x, at.y + grab.y, 0.3);
    },
    up() {
      if (s.held < 0) return;
      const piece = pieces[s.held]!;
      s.held = -1;
      const from = piece.g.position.clone();
      const fits = Math.hypot(from.x - piece.place.x, from.y - piece.place.y) < CLOSE;
      const to = fits ? piece.place : piece.lying;
      const size = piece.g.scale.x;
      if (!fits && from.y > -0.4) {
        sound.wrong();
        ctx.say("Not there. Match the picture.");
        ctx.miss();
      }
      piece.done = fits;
      ctx.tween(
        0.16,
        (t) => {
          piece.g.position.lerpVectors(from, to, ease.out(t));
          piece.g.scale.setScalar(size + ((fits ? 1 : SMALL) - size) * t);
        },
        () => {
          if (!fits) return;
          sound.clunk();
          ctx.buzz(20);
          piece.glow.opacity = 0;
          s.done++;
          ctx.progress(s.done, 5);
          ctx.particles.emit(piece.place.clone().setZ(0.2), {
            count: 14,
            color: 0xffd98a,
            speed: 2.4,
            size: 0.05,
          });
          if (s.done < 5) return ctx.say(s.done === 4 ? "Last piece!" : "It fits!");
          s.won = true;
          ctx.say("Whole again!");
          ctx.buzz([20, 30, 50]);
          ctx.shake(0.08);
          ctx.after(0.4, () => {
            medal.position.copy(HOME).setZ(0.05);
            medal.scale.setScalar(R);
            scene.add(medal);
            pieces.forEach((o) => (o.g.visible = false));
            present(ctx, v3(0, 0.5, 2), 1.45);
          });
        },
      );
    },
    update(_dt, time) {
      run(bulbs, time);
      ringMat.color.setHex(s.won ? 0xffc94d : GREEN);
      // Where the piece in hand goes, a hint that grows the longer it takes.
      pieces.forEach((o, i) => {
        if (!o.done)
          o.glow.opacity =
            s.held === i ? 0.3 + Math.min(0.25, time * 0.006) + Math.sin(time * 6) * 0.1 : 0.1;
      });
    },
  };
};
