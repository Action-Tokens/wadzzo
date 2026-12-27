import * as THREE from "three";

import { COLOR, FONT, matte, mesh, metal, painted, TAU, v3 } from "./kit";

/** The look the games share: a night-green cabinet, neon edges, and a sign with running bulbs. */
export const GREEN = 0x3df08c;

/** Light that keeps its colour whatever the scene's lights do. */
export const neon = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra });

/** The dark metal every frame is made of, and the gold on it. */
export const frameMetal = () => metal(0x1d2b2c, 0.38);
export const gold = () => metal(COLOR.brass, 0.28);

/** Something lit: it never throws or takes a shadow. */
export function lit(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  parent: THREE.Object3D,
  x = 0,
  y = 0,
  z = 0,
) {
  const m = mesh(geometry, material, parent, x, y, z);
  m.castShadow = m.receiveShadow = false;
  return m;
}

/** A rectangle with round corners, its middle at (0, `y`). */
export function rounded<T extends THREE.Path>(path: T, w: number, h: number, r: number, y = 0): T {
  const [x0, x1, y0, y1] = [-w / 2, w / 2, y - h / 2, y + h / 2];
  path.moveTo(x0 + r, y0).lineTo(x1 - r, y0);
  path.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false).lineTo(x1, y1 - r);
  path.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false).lineTo(x0 + r, y1);
  path.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false).lineTo(x0, y0 + r);
  path.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** Paints the cabinet's back: green light from (`x`, `y`), and rays from the bottom or the middle. */
export function nightGreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  x: number,
  y: number,
) {
  const glow = g.createRadialGradient(x, y, 20, x, y, Math.max(w, h) * 0.65);
  glow.addColorStop(0, "#1c6b52");
  glow.addColorStop(0.5, "#0d3b34");
  glow.addColorStop(1, "#061a1c");
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
}
export function rays(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.fillStyle = "rgba(140,255,200,.05)";
  for (let i = 0; i < 36; i += 2) {
    g.beginPath();
    g.moveTo(x, y);
    g.arc(x, y, r, (i * TAU) / 36, ((i + 1) * TAU) / 36);
    g.fill();
  }
}

export type Bulbs = THREE.MeshBasicMaterial[];

/** Bulbs at the given points. `run` lights every third one, moving along. */
export const bulbsAt = (points: THREE.Vector3[], parent: THREE.Object3D, size = 0.055): Bulbs => {
  const shape = new THREE.SphereGeometry(size, 12, 8);
  return points.map((p) => {
    const bulb = neon(0xffd98a);
    lit(shape, bulb, parent, p.x, p.y, p.z);
    return bulb;
  });
};
export const run = (bulbs: Bulbs, time: number) =>
  bulbs.forEach((b, i) => b.color.setHex((i + Math.floor(time * 3)) % 3 ? 0x8a6a35 : 0xffe2a0));

/** Points round a circle, facing the player. */
export const circle = (n: number, r: number, z = 0) =>
  Array.from({ length: n }, (_, i) =>
    v3(Math.cos((i * TAU) / n) * r, Math.sin((i * TAU) / n) * r, z),
  );

/** The lit sign with the game's name, its middle at (0, `y`, `z`). Returns its bulbs. */
export function sign(text: string, parent: THREE.Object3D, w: number, y: number, z: number): Bulbs {
  const h = 1.14;
  const inner = { w: w - 0.8, h: 0.8 };
  const tall = Math.round((1024 * inner.h) / inner.w);
  const face = painted(1024, tall, (g) => {
    const fill = g.createLinearGradient(0, 0, 0, tall);
    fill.addColorStop(0, "#14493a");
    fill.addColorStop(1, "#071f1c");
    g.fillStyle = fill;
    g.fillRect(0, 0, 1024, tall);
    let size = Math.round(tall * 0.56);
    do g.font = `800 ${size}px ${FONT}`;
    while (g.measureText(text).width > 920 && --size > 20);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.shadowColor = "#3df08c";
    g.shadowBlur = 34;
    g.fillStyle = "#eafff2";
    g.fillText(text, 512, tall * 0.53);
  });
  mesh(
    new THREE.ExtrudeGeometry(rounded(new THREE.Shape(), w, h, 0.3, y), {
      depth: 0.4,
      bevelSize: 0.05,
      bevelThickness: 0.05,
      curveSegments: 16,
    }),
    frameMetal(),
    parent,
    0,
    0,
    z - 0.35,
  );
  lit(
    new THREE.PlaneGeometry(inner.w, inner.h),
    neon(0xffffff, { map: face }),
    parent,
    0,
    y,
    z + 0.12,
  );
  const edge = rounded(new THREE.Path(), w - 0.32, h - 0.2, 0.22, y);
  return bulbsAt(
    edge
      .getSpacedPoints(26)
      .slice(0, -1)
      .map((p) => v3(p.x, p.y, z + 0.13)),
    parent,
  );
}

/** The arcade cabinet, open 4.8 wide and 7.9 high around (0, 0): a night-green back, a dark frame with a neon edge, and a lit sign on top. */
export function cabinet(scene: THREE.Scene, name: string) {
  const back = painted(512, 800, (g) => {
    nightGreen(g, 512, 800, 256, 370);
    rays(g, 256, 800, 1000);
  });
  mesh(
    new THREE.PlaneGeometry(5.1, 8.2),
    new THREE.MeshStandardMaterial({ map: back, roughness: 1, envMapIntensity: 0.4 }),
    scene,
    0,
    0,
    -0.45,
  );
  mesh(new THREE.BoxGeometry(5.3, 8.3, 0.2), matte(0x0a1514), scene, 0, 0, -0.6);

  const shape = rounded(new THREE.Shape(), 5.7, 8.7, 0.45);
  shape.holes.push(rounded(new THREE.Path(), 4.8, 7.9, 0.2));
  mesh(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.6,
      bevelSize: 0.06,
      bevelThickness: 0.06,
      bevelSegments: 4,
      curveSegments: 16,
    }),
    frameMetal(),
    scene,
    0,
    0,
    -0.5,
  );
  const edge = new THREE.CatmullRomCurve3(
    rounded(new THREE.Path(), 5.24, 8.3, 0.3)
      .getSpacedPoints(160)
      .slice(0, -1)
      .map((p) => v3(p.x, p.y, 0.19)),
    true,
  );
  lit(new THREE.TubeGeometry(edge, 320, 0.045, 8, true), neon(GREEN), scene);
  return sign(name, scene, 4.3, 4.75, 0);
}

/** A square tray, open `size` wide around (0, 0): the cabinet's look, for games on a flat board. */
export function tray(scene: THREE.Object3D, size: number, name: string) {
  const back = painted(512, 512, (g) => {
    nightGreen(g, 512, 512, 256, 256);
    rays(g, 256, 256, 512);
  });
  mesh(
    new THREE.PlaneGeometry(size + 0.1, size + 0.1),
    new THREE.MeshStandardMaterial({ map: back, roughness: 1, envMapIntensity: 0.4 }),
    scene,
    0,
    0,
    -0.3,
  );
  mesh(new THREE.BoxGeometry(size + 0.4, size + 0.4, 0.2), matte(0x0a1514), scene, 0, 0, -0.45);
  const shape = rounded(new THREE.Shape(), size + 0.8, size + 0.8, 0.45);
  shape.holes.push(rounded(new THREE.Path(), size, size, 0.2));
  const rim = { depth: 0.7, bevelSize: 0.05, bevelThickness: 0.05, curveSegments: 16 };
  mesh(new THREE.ExtrudeGeometry(shape, rim), frameMetal(), scene, 0, 0, -0.45);
  const edge = new THREE.CatmullRomCurve3(
    rounded(new THREE.Path(), size + 0.4, size + 0.4, 0.3)
      .getSpacedPoints(120)
      .slice(0, -1)
      .map((p) => v3(p.x, p.y, 0.32)),
    true,
  );
  lit(new THREE.TubeGeometry(edge, 240, 0.045, 8, true), neon(GREEN), scene);
  return sign(name, scene, 4.3, size / 2 + 1.18, 0);
}

/** A word or number lit up on its own, `h` high. */
export function label(
  text: string,
  parent: THREE.Object3D,
  h: number,
  x: number,
  y: number,
  z: number,
  color = "#eafff2",
) {
  const w = Math.max(1, text.length * 0.62);
  const map = painted(Math.round(128 * w), 128, (g) => {
    g.font = `800 96px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.fillText(text, 64 * w, 68, 124 * w);
  });
  const material = neon(0xffffff, { map, transparent: true, depthWrite: false });
  return lit(new THREE.PlaneGeometry(h * w, h), material, parent, x, y, z);
}

/** The plain dark wall behind a game that is not over the live camera. */
export const wall = (scene: THREE.Object3D) =>
  mesh(new THREE.PlaneGeometry(40, 40), matte(0x101715), scene, 0, 0, -1);
