import * as THREE from "three";

import { DIG_STROKES, digDepth } from "@wadzzo/ar-core/ar/dig";
import type { DigStage } from "@wadzzo/ar-core/ar/seek";

import { AreaMark } from "./areaMark";

export const LABEL_W = 480;
export const LABEL_H = 152;
/** How much of the screen's width the banner takes, near and far. */
export const LABEL_WIDTH = 0.25;
/** The shovel's height as a share of the screen's width: it stands right in front of the fan. */
export const SHOVEL = 0.72;
/** How long it takes to go into the ground once that is found, seconds. */
export const GROWS_S = 0.5;
/** The patch of earth, as a share of the shovel. */
export const EARTH = 0.31;
/** The earth is seen from at least this far above, or a far hole would be a line on the ground. */
export const SEEN_FROM = (24 * Math.PI) / 180;
const AMBER = "#ffb629";
export const TAG_W = 192;
export const TAG_H = 88;
const INK = "#2a1602";
/** Clods in one shovelful, and how long a loose one lies there. */
const CLODS = 16;
const CLOD_LIFE_S = 1.5;
/** Where the shovelfuls land: beside the hole, away from the banner's side. */
const PILE = { x: -1.5, z: 0.15 } as const;

/** The thumb on the screen: how high it holds the shovel (0 to 1), and to which side (-1 to 1). */
export type ShovelHand = { lift: number; lean: number };

type Clod = { mesh: THREE.Mesh; v: THREE.Vector3; spin: number; age: number; size: number };
type Puff = { sprite: THREE.Sprite; age: number };

/** The banner over the area. */
export function drawLabel(ctx: CanvasRenderingContext2D, title: string, note: string) {
  ctx.clearRect(0, 0, LABEL_W, LABEL_H);
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.roundRect(4, 4, LABEL_W - 8, LABEL_H - 8, 34);
  ctx.fill();

  ctx.fillStyle = INK;
  ctx.textBaseline = "middle";
  const write = (text: string, y: number, weight: number, size: number) => {
    ctx.font = `${weight} ${size}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(text, 30, y, LABEL_W - 60);
  };
  write(title, 54, 800, 52);
  write(note, 106, 600, 40);
}

/** "Dig", over the shovel. */
export function drawTag(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(3, 3, TAG_W - 6, TAG_H - 6, 26);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "800 50px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("Dig", TAG_W / 2, TAG_H / 2 + 3);
}

/** The same "random" numbers every time, so a site doesn't change its shape. */
function sequence(seed: number) {
  let n = seed;
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Crumbly brown earth: specks and small stones, light and dark. */
function speckle(ctx: CanvasRenderingContext2D, size: number) {
  const next = sequence(7);
  ctx.fillStyle = "#6d4a2c";
  ctx.fillRect(0, 0, size, size);
  const browns = ["#4d3119", "#5b3b20", "#7d5836", "#8f6a45", "#3c2512", "#a08361"];
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = browns[Math.floor(next() * browns.length)]!;
    ctx.globalAlpha = 0.35 + next() * 0.5;
    const r = next() ** 3 * size * 0.028 + 1;
    ctx.beginPath();
    ctx.ellipse(next() * size, next() * size, r, r * (0.5 + next() * 0.5), next() * 3, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** A ragged round patch, `inner` to `outer` of the canvas's half. */
function raggedDisc(ctx: CanvasRenderingContext2D, size: number, inner: number, outer: number) {
  const next = sequence(23);
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const turn = ((i % 60) / 60) * Math.PI * 2;
    const r = (size / 2) * (inner + (outer - inner) * next());
    ctx.lineTo(size / 2 + Math.cos(turn) * r, size / 2 + Math.sin(turn) * r);
  }
  ctx.closePath();
}

/** An uneven lump of earth, about `r` in radius. */
function lump(r: number, seed: number, detail = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const at = g.attributes.position!;
  for (let i = 0; i < at.count; i++) {
    // From where the point is, so the triangles that share it stay joined.
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const k = 1 + 0.22 * Math.sin((x * 7 + y * 11 + z * 5) / r + seed);
    at.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A spade's blade: pointed, dished, its tip at the origin and worn darker by earth. */
function bladeGeometry() {
  const [across, up] = [10, 14];
  const g = new THREE.PlaneGeometry(2, 1, across, up);
  const at = g.attributes.position!;
  const colours = new Float32Array(at.count * 3);
  const [earth, steel, c] = [
    new THREE.Color(0x5a4028),
    new THREE.Color(0xc3cbd2),
    new THREE.Color(),
  ];
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i);
    const v = at.getY(i) + 0.5;
    const half = 0.115 * Math.min(1, (v / 0.5) ** 0.55) * (1 - 0.1 * v);
    at.setXYZ(i, u * half, v * 0.33, -0.042 * (1 - u * u) + 0.05 * (1 - v) ** 2);
    c.lerpColors(earth, steel, THREE.MathUtils.smoothstep(v + 0.12 * Math.sin(u * 7), 0.3, 0.62));
    c.toArray(colours, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Where a hunt's piece is buried (docs/hunts): a patch of loose earth on the exact spot with a spade
 * standing in it, and a banner beside its handle. The spade follows the fan's thumb the way one is
 * used: pushed down it goes into the ground; pulled up it is levered back, comes out with a load of
 * earth and throws it on a pile beside the hole. Everything is measured from the ground, `y = 0`,
 * with `z` towards the fan.
 */
export class DigSite {
  readonly group = new THREE.Group();
  private readonly ground = new THREE.Group();
  private readonly spade = new THREE.Group();
  /** The earth on the blade. */
  private readonly load: THREE.Mesh;
  private readonly mound: THREE.Mesh;
  private readonly pile: THREE.Mesh;
  private readonly hole: THREE.Mesh;
  private readonly rim: THREE.Mesh[] = [];
  private readonly label: THREE.Sprite;
  set quiet(quiet: boolean) {
    this.mark.quiet = quiet;
  }

  private readonly tag: THREE.Sprite;
  private readonly canvas = document.createElement("canvas");
  private readonly texture: THREE.CanvasTexture;
  private readonly dust: THREE.CanvasTexture;
  /** Everything to free again. */
  private readonly owned: { dispose(): void }[] = [];
  private readonly soil: THREE.MeshStandardMaterial;
  private readonly clodShapes = [1, 2, 3].map((n) => lump(0.1, n, 0));
  private clods: Clod[] = [];
  private puffs: Puff[] = [];

  private mark = new AreaMark();
  private stage: DigStage = "find";
  private held = 0;
  private grown = 1;
  private strokes = 0;
  /** What is drawn, easing towards `strokes`. */
  private depth = 0;
  private last = 0;
  private hand: ShovelHand | null = null;
  /** How high the spade is and how fast it moves: it has weight, so it lags and settles. */
  private lift = 0;
  private speed = 0;
  private lean = 0;
  /** The turn of the wrist that throws the earth off. */
  private swing = 0;
  private swingSpeed = 0;
  /** Shaking from hitting the ground. */
  private jolt = 0;
  private loaded = false;
  /** A stroke made without a thumb sliding (held, tapped): the spade does it by itself. */
  private kick = 0;
  private painted = "";
  private readonly at = new THREE.Vector3();
  /** The ground: what of the blade is under it can't be seen. */
  private readonly surface = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor() {
    const own = <T extends { dispose(): void }>(thing: T) => {
      this.owned.push(thing);
      return thing;
    };
    const earthMap = own(canvasTexture(256, (ctx) => speckle(ctx, 256)));
    this.soil = own(new THREE.MeshStandardMaterial({ map: earthMap, roughness: 1 }));
    const flat = (radius: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(own(new THREE.CircleGeometry(radius, 40)), own(material));
      mesh.rotation.x = -Math.PI / 2;
      return mesh;
    };

    // Loose earth with a ragged edge. Solid, so what is under it (the blade) can't be seen.
    const patchMap = own(
      canvasTexture(512, (ctx) => {
        raggedDisc(ctx, 512, 0.78, 0.99);
        ctx.clip();
        speckle(ctx, 512);
      }),
    );
    const patch = flat(
      1.35,
      new THREE.MeshStandardMaterial({ map: patchMap, alphaTest: 0.5, roughness: 1 }),
    );
    const holeMap = own(
      canvasTexture(256, (ctx) => {
        raggedDisc(ctx, 256, 0.86, 0.99);
        const deep = ctx.createRadialGradient(128, 150, 20, 128, 128, 128);
        deep.addColorStop(0, "#070402");
        deep.addColorStop(0.65, "#1a0e06");
        deep.addColorStop(1, "#4a2f18");
        ctx.fillStyle = deep;
        ctx.fill();
      }),
    );
    this.hole = flat(0.8, new THREE.MeshBasicMaterial({ map: holeMap, alphaTest: 0.5 }));
    this.hole.position.y = 0.03;

    const heap = own(lump(1, 4, 3));
    this.mound = new THREE.Mesh(heap, this.soil);
    this.pile = new THREE.Mesh(heap, this.soil);
    this.pile.position.set(PILE.x, 0, PILE.z);
    const next = sequence(91);
    const rimShape = own(lump(0.17, 2, 1));
    for (let i = 0; i < 16; i++) {
      const stone = new THREE.Mesh(rimShape, this.soil);
      const turn = (i / 16) * Math.PI * 2 + next() * 0.25;
      stone.position.set(Math.cos(turn), 0.04, Math.sin(turn));
      stone.rotation.set(next() * 6, next() * 6, 0);
      stone.userData.size = 0.7 + next() * 0.8;
      this.rim.push(stone);
    }
    this.ground.add(patch, this.hole, this.mound, this.pile, ...this.rim);

    const steel = own(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        metalness: 0.35,
        roughness: 0.38,
        clippingPlanes: [this.surface],
      }),
    );
    const iron = own(
      new THREE.MeshStandardMaterial({ color: 0x8d959c, metalness: 0.4, roughness: 0.45 }),
    );
    const wood = own(new THREE.MeshStandardMaterial({ color: 0xc08a4e, roughness: 0.62 }));
    const paint = own(
      new THREE.MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.25 }),
    );
    const part = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => {
      const mesh = new THREE.Mesh(own(g), m);
      mesh.position.y = y;
      this.spade.add(mesh);
      return mesh;
    };
    part(bladeGeometry(), steel);
    // The step for a foot, along the top of the blade.
    part(new THREE.CapsuleGeometry(0.009, 0.19, 4, 8).rotateZ(Math.PI / 2), iron, 0.328);
    part(new THREE.CylinderGeometry(0.021, 0.034, 0.17, 14), iron, 0.37).position.z = -0.02;
    part(new THREE.CylinderGeometry(0.0175, 0.02, 0.5, 14), wood, 0.65).position.z = -0.02;
    part(new THREE.CylinderGeometry(0.023, 0.021, 0.05, 14), paint, 0.875).position.z = -0.02;
    // The grip: two arms opening to a bar to hold.
    for (const side of [-1, 1]) {
      const arm = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.885, -0.02),
        new THREE.Vector3(side * 0.045, 0.915, -0.02),
        new THREE.Vector3(side * 0.066, 0.985, -0.02),
      ]);
      part(new THREE.TubeGeometry(arm, 12, 0.012, 8), paint);
    }
    part(
      new THREE.CapsuleGeometry(0.0165, 0.13, 4, 12).rotateZ(Math.PI / 2),
      wood,
      0.985,
    ).position.z = -0.02;
    this.load = part(lump(0.1, 5, 2), this.soil, 0.17);
    this.load.scale.set(0.95, 1.15, 0.6);
    this.load.position.z = 0.012;

    this.dust = own(
      canvasTexture(64, (ctx) => {
        const soft = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        soft.addColorStop(0, "rgba(150,118,84,0.75)");
        soft.addColorStop(1, "rgba(150,118,84,0)");
        ctx.fillStyle = soft;
        ctx.fillRect(0, 0, 64, 64);
      }),
    );
    this.tag = this.digTag();
    this.canvas.width = LABEL_W;
    this.canvas.height = LABEL_H;
    this.texture = own(new THREE.CanvasTexture(this.canvas));
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(
      own(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthTest: false })),
    );
    this.label.renderOrder = 10;
    this.group.add(this.mark.group, this.ground, this.spade, this.label, this.tag);
  }

  /** "Dig", over the shovel. */
  private digTag() {
    const canvas = document.createElement("canvas");
    canvas.width = TAG_W;
    canvas.height = TAG_H;
    const ctx = canvas.getContext("2d");
    if (ctx) drawTag(ctx);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(
      new THREE.SpriteMaterial({ map, transparent: true, depthTest: false }),
    );
    tag.renderOrder = 11;
    return tag;
  }

  /** `title` over `note`. Painted again only when a word changes. */
  setLabel(title: string, note: string) {
    const key = `${title}|${note}`;
    const ctx = this.canvas.getContext("2d");
    if (key === this.painted || !ctx) return;
    this.painted = key;
    drawLabel(ctx, title, note);
    this.texture.needsUpdate = true;
  }

  /** Where the fan is with it; `held` is how far this step is done, 0 to 1. */
  setStage(stage: DigStage, held: number) {
    if (stage === "dig" && this.stage !== "dig") {
      this.grown = 0;
      this.jolt = 1;
      this.crumbs();
    }
    this.stage = stage;
    this.held = held;
  }

  /** The strokes so far, and the thumb sliding on the screen, if one is. */
  setStrokes(strokes: number, hand: ShovelHand | null) {
    this.hand = hand;
    if (strokes === this.strokes) return;
    if (strokes > this.strokes) {
      // The blade goes in: a jolt, crumbs, and earth on it to bring up.
      this.jolt = 1;
      this.loaded = true;
      this.crumbs();
      if (hand === null) this.kick = 1;
    }
    this.strokes = strokes;
    if (this.dug) this.throwEarth(CLODS * 2, true);
  }

  get dug() {
    return this.strokes >= DIG_STROKES;
  }

  private addClod(at: THREE.Vector3, v: THREE.Vector3, size: number) {
    const shape = this.clodShapes[this.clods.length % this.clodShapes.length]!;
    const mesh = new THREE.Mesh(shape, this.soil);
    mesh.position.copy(at);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    this.ground.add(mesh);
    this.clods.push({ mesh, v, size, age: 0, spin: (Math.random() - 0.5) * 14 });
  }

  private puff(x: number, y: number) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.dust, transparent: true, depthWrite: false }),
    );
    sprite.position.set(x, y, 0.3);
    this.ground.add(sprite);
    this.puffs.push({ sprite, age: 0 });
  }

  private crumbs() {
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      this.addClod(
        new THREE.Vector3(side * (0.35 + Math.random() * 0.2), 0.12, 0.25),
        new THREE.Vector3(side * (0.6 + Math.random()), 1.4 + Math.random(), Math.random()),
        0.35 + Math.random() * 0.4,
      );
    }
    this.puff(0, 0.25);
  }

  /** A shovelful onto the pile; or, `around`, everywhere as the piece breaks out. */
  private throwEarth(count: number, around = false) {
    const flight = 0.62;
    for (let i = 0; i < count; i++) {
      const spread = () => (Math.random() - 0.5) * 0.7;
      const from = around
        ? new THREE.Vector3(spread(), 0.2, spread())
        : new THREE.Vector3(-0.25 + spread() * 0.6, 1.25 + spread() * 0.6, 0.1);
      const turn = Math.random() * Math.PI * 2;
      const to = around
        ? new THREE.Vector3(Math.cos(turn) * 1.6, 0, Math.sin(turn) * 1.6)
        : new THREE.Vector3(PILE.x + spread(), 0, PILE.z + spread());
      const t = flight * (0.85 + Math.random() * 0.4);
      const v = to.sub(from).divideScalar(t);
      v.y += 0.5 * 9.8 * t;
      this.addClod(from, v, 0.5 + Math.random() ** 2 * 1.1);
    }
    this.puff(around ? 0 : PILE.x * 0.6, around ? 0.5 : 0.9);
  }

  /** `span` is how many metres the screen is wide at the site; `above` the angle it's seen from. */
  update(span: number, above: number) {
    const now = performance.now();
    const dt = Math.min(0.04, (now - this.last) / 1000);
    this.last = now;
    const planted = this.stage === "dig";
    this.mark.group.visible = !planted;
    if (!planted) this.mark.update(span, Math.max(0, SEEN_FROM - above), this.stage, this.held);
    this.ground.visible = planted;
    // In with a little too much, and back.
    this.grown = Math.min(1, this.grown + dt / GROWS_S);
    const t = this.grown - 1;
    const tall = span * SHOVEL * Math.max(0.01, 1 + 2.7 * t ** 3 + 1.7 * t ** 2);
    const working = this.hand !== null || this.strokes > 0;

    // The earth: the loose mound goes, the hole opens with clods round it and the pile grows.
    this.depth += (digDepth(this.strokes) - this.depth) * Math.min(1, dt * 7);
    const d = this.depth;
    this.surface.constant = -this.group.getWorldPosition(this.at).y;
    this.ground.scale.setScalar(tall * EARTH);
    this.ground.rotation.x = Math.max(0, SEEN_FROM - above);
    this.mound.visible = d < 0.5;
    this.mound.scale.set(0.95 - d * 0.7, 0.24 * (1 - d * 2) + 0.01, 0.9 - d * 0.7);
    this.hole.visible = d > 0.03;
    this.hole.scale.setScalar(0.35 + d * 0.65);
    for (const stone of this.rim) {
      const size = stone.userData.size as number;
      stone.visible = d > 0.03;
      stone.scale.setScalar(size * Math.min(1, 0.35 + d));
      const { x, z } = stone.position;
      const out = (0.8 * (0.35 + d * 0.65) + 0.06) / (Math.hypot(x, z) || 1);
      stone.position.set(x * out, 0.04, z * out);
    }
    this.pile.visible = d > 0.12;
    this.pile.scale.set(0.2 + d * 0.42, 0.06 + d * 0.36, 0.2 + d * 0.36);

    // The spade: pulled by the thumb like something with weight, and held back by the ground.
    this.kick = Math.max(0, this.kick - dt * 2.4);
    const to = this.hand?.lift ?? Math.sin(this.kick * Math.PI);
    const inGround = this.lift < 0.18 && to > this.lift;
    this.speed += ((to - this.lift) * (inGround ? 260 : 520) - this.speed * 32) * dt;
    this.lift = Math.min(1.08, Math.max(-0.12, this.lift + this.speed * dt));
    this.lean += ((this.hand?.lean ?? 0) - this.lean) * Math.min(1, dt * 14);
    if (this.loaded && this.lift > 0.72) {
      this.loaded = false;
      this.swingSpeed = 11;
      this.throwEarth(CLODS);
    }
    this.swingSpeed += (-this.swing * 130 - this.swingSpeed * 13) * dt;
    this.swing += this.swingSpeed * dt;
    this.jolt = Math.max(0, this.jolt - dt * 4.5);
    const shake = this.jolt ** 2 * Math.sin(now * 0.075);

    const up = THREE.MathUtils.clamp(this.lift, 0, 1);
    // Levered back to break the earth loose, then level again as it comes up.
    const pry = Math.sin(Math.min(1, up / 0.62) * Math.PI) * 0.34;
    const carry = THREE.MathUtils.smoothstep(up, 0.45, 1);
    this.spade.visible = planted && !this.dug;
    this.spade.scale.setScalar(tall);
    this.spade.position.set(
      tall * (carry * 0.05 * (1 - this.swing) + this.lean * 0.06 * carry),
      tall * (this.lift * 0.34 - (working ? 0.17 : 0.11) - d * 0.05),
      0,
    );
    this.spade.rotation.set(
      working ? -carry * 0.3 : 0,
      working ? 0.35 - this.swing * 0.9 : Math.sin(now * 0.0011) * 0.75,
      working ? -pry - carry * 0.12 - this.lean * 0.3 + this.swing * 0.75 + shake * 0.05 : 0.05,
    );
    this.load.visible = this.loaded && up > 0.12;

    // Once the shovel stands there the words are on the screen, clear of its handle.
    this.label.visible = this.stage === "find" && !this.mark.quiet;
    const width = span * LABEL_WIDTH;
    this.label.scale.set(width, width * (LABEL_H / LABEL_W), 1);
    this.label.position.set(0, span * 0.36, 0);
    this.tag.visible = planted && !working;
    this.tag.scale.set(span * 0.11, span * 0.11 * (TAG_H / TAG_W), 1);
    this.tag.position.y = tall * 0.92 + span * 0.035;

    this.clods = this.clods.filter((c) => {
      c.age += dt;
      if (c.age > CLOD_LIFE_S) {
        c.mesh.removeFromParent();
        return false;
      }
      const { position: p, rotation: r } = c.mesh;
      if (c.v.lengthSq() > 0) {
        c.v.y -= 9.8 * dt;
        p.addScaledVector(c.v, dt);
        r.x += c.spin * dt;
        r.z += c.spin * 0.6 * dt;
        if (p.y < 0.05 && c.v.y < 0) {
          // Earth doesn't bounce much: a small hop, then it lies there.
          p.y = 0.05;
          if (c.v.y > -1.6) c.v.set(0, 0, 0);
          else c.v.set(c.v.x * 0.3, -c.v.y * 0.18, c.v.z * 0.3);
        }
      }
      c.mesh.scale.setScalar(c.size * Math.min(1, (CLOD_LIFE_S - c.age) / 0.3));
      return true;
    });
    this.puffs = this.puffs.filter((p) => {
      p.age += dt;
      const t = p.age / 0.7;
      if (t >= 1) {
        p.sprite.material.dispose();
        p.sprite.removeFromParent();
        return false;
      }
      p.sprite.scale.setScalar(0.6 + t * 1.5);
      p.sprite.material.opacity = 0.7 * (1 - t);
      p.sprite.position.y += dt * 0.35;
      return true;
    });
  }

  dispose() {
    this.group.removeFromParent();
    this.mark.dispose();
    for (const p of this.puffs) p.sprite.material.dispose();
    for (const shape of this.clodShapes) shape.dispose();
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
    for (const thing of this.owned) thing.dispose();
  }
}
