import type { ViroHandle, ViroSceneApi } from "@reactvision/viro-web-renderer";
import { DIG_STROKES } from "@wadzzo/ar-core/ar/dig";
import { pinStatus } from "@wadzzo/ar-core/ar/rarity";
import type { Look } from "@wadzzo/ar-core/ar/seek";
import { moveSpade, restingSpade, spadePose } from "@wadzzo/ar-core/ar/spade";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import { formatDistance } from "@wadzzo/platform/units";
import * as THREE from "three";

import type { HuntPiece } from "../hunts";
import { Approach } from "../stage/approach";
import type { ArBody } from "../stage/types";
import { PIN_FLOAT_HEIGHT_M, PIN_RADIUS_M, RISE_MS } from "../webgl/ArPinObject3D";
import { AREA_BEAM, AREA_PULSE_MS, AREA_WIDTH } from "../webgl/areaMark";
import { CARD_H, CARD_W, drawPinCard, loadCardArt } from "../webgl/card";
import {
  drawLabel,
  EARTH,
  GROWS_S,
  LABEL_H,
  LABEL_W,
  LABEL_WIDTH,
  SEEN_FROM,
  SHOVEL,
  type ShovelHand,
  TAG_H,
  TAG_W,
} from "../webgl/digSite";
import { pieceMeshes } from "./meshes";

/** A turn of the coin takes this long, and it goes this far up and down (as the WebGL pins do). */
const SPIN_RATE = 0.5 / 3;
const BOB_M = PIN_RADIUS_M * 0.18;
/** How much of the screen's width a dug-out piece fills. */
const PIECE_WIDTH = 0.72;
export const CLODS = 18;

/**
 * A picture painted here and shown there: whoever shows it hears when it is painted again. Folded it
 * takes no memory to speak of: with a hundred pins around, every card at once closes a phone's page.
 */
export class Painting {
  readonly canvas = document.createElement("canvas");
  onPaint: (() => void) | null = null;

  constructor(
    readonly width: number,
    readonly height: number,
    private folded = false,
  ) {
    this.canvas.width = folded ? 1 : width;
    this.canvas.height = folded ? 1 : height;
  }

  fold(folded: boolean) {
    if (folded === this.folded) return;
    this.folded = folded;
    this.canvas.width = folded ? 1 : this.width;
    this.canvas.height = folded ? 1 : this.height;
    if (folded) this.onPaint?.();
  }

  /** Nothing while folded: it is painted again once it is unfolded. */
  paint(draw: (ctx: CanvasRenderingContext2D) => void) {
    if (this.folded) return;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    draw(ctx);
    this.onPaint?.();
  }
}

type Clod = { at: THREE.Vector3; v: THREE.Vector3; size: number; age: number };
type V3 = [number, number, number];
type Move = (
  part: string,
  to: { at?: V3; turn?: V3; size?: V3 | number; show?: boolean; fade?: number },
) => void;

/**
 * A pin as ReactVision draws it. Its nodes are made once, as components (`PinNodes`), and moved from
 * here on every frame straight in the engine: nothing is rendered by React while the fan looks round.
 */
export class ViroBody implements ArBody {
  readonly id: string;
  readonly buried: boolean;
  readonly card: Painting | null;
  readonly label: Painting | null;
  private place = new THREE.Object3D();
  private way = new Approach(this.place.position);
  private parts = new Map<string, ViroHandle>();
  private phase: number;

  private distanceM: number | null = null;
  private inRange = false;
  private isOpen = false;
  private shown = 0;
  private cardArt: HTMLImageElement | null = null;
  private cardWidth = 1;
  private cardY = 0;

  private spade = restingSpade();
  private hand: ShovelHand | null = null;
  private strokes = 0;
  private grown = 1;
  private clods: Clod[] = [];
  private outAt: number | null = null;
  private last = performance.now();
  private read = new THREE.Euler();
  quiet = false;

  constructor(
    private pin: ArPin,
    readonly piece: HuntPiece | null,
    private gone: () => void,
  ) {
    this.id = pin.id;
    this.buried = piece !== null && pinStatus(pin) === "collectible";
    this.card = this.buried ? null : new Painting(CARD_W, CARD_H, true);
    this.label = this.buried ? new Painting(LABEL_W, LABEL_H) : null;
    this.phase = ((pin.lat + pin.lng) * 1e6) % (Math.PI * 2);
    this.repaint();
  }

  /** For a node's `onNodeHandle`. */
  part = (name: string) => (handle: ViroHandle) => {
    if (handle) this.parts.set(name, handle);
    else this.parts.delete(name);
  };

  getPin() {
    return this.pin;
  }
  getMesh() {
    return this.place;
  }
  get stage() {
    return this.way.stage;
  }
  get home() {
    return this.way.home;
  }
  get diggable() {
    return this.buried && this.stage === "dig";
  }

  approach(look: Look | null, dt: number, eye: THREE.Vector3, ahead: THREE.Vector3) {
    if (!this.buried || this.outAt !== null) return;
    const was = this.stage;
    this.way.step(look, dt, eye, ahead);
    if (this.stage === "dig" && was !== "dig") {
      this.grown = 0;
      this.throwEarth(6, true);
    }
  }

  setStrokes(strokes: number, hand: ShovelHand | null) {
    this.strokes = strokes;
    this.hand = hand;
  }

  setRangeInfo(distanceM: number, inRange: boolean) {
    const rounded = Math.round(distanceM);
    if (rounded === this.distanceM && inRange === this.inRange) return;
    this.distanceM = rounded;
    this.inRange = inRange;
    this.repaint();
  }

  private repaint() {
    this.card?.paint((c) =>
      drawPinCard(c, this.pin, this.piece, this.distanceM, this.inRange, this.cardArt),
    );
    const { piece } = this;
    if (!piece) return;
    const which = piece.joined ? `Piece ${piece.index + 1} of ${piece.count}` : piece.title;
    this.label?.paint((c) =>
      drawLabel(
        c,
        this.inRange ? "Dig here" : "Treasure ahead",
        this.distanceM === null ? which : `${which} · ${formatDistance(this.distanceM)}`,
      ),
    );
  }

  open() {
    if (this.isOpen || !this.card || this.piece?.joined) return;
    this.isOpen = true;
    this.card.fold(false);
    this.repaint();
    if (!this.cardArt)
      loadCardArt(this.pin, (art) => {
        if (!this.isOpen) return;
        this.cardArt = art;
        this.repaint();
      });
  }
  close() {
    this.isOpen = false;
  }

  placeCard(width: number, foot: number) {
    this.cardWidth = width;
    this.cardY = foot + (width * CARD_H) / CARD_W / 2;
  }

  aimedAtCard({ ray }: THREE.Raycaster) {
    if (!this.isOpen) return false;
    const middle = this.place.position.clone();
    middle.y += this.cardY;
    const far = middle.distanceTo(ray.origin);
    const met = ray.at(far, new THREE.Vector3()).sub(middle);
    const half = this.cardWidth / 2;
    return Math.hypot(met.x, met.z) < half && Math.abs(met.y) < (half * CARD_H) / CARD_W;
  }

  /** Everything is done in `draw`, once the camera is where it will be drawn from. */
  update() {
    /* nothing before that */
  }

  dispose() {
    this.gone();
  }

  private throwEarth(count: number, around = false) {
    for (let i = 0; i < count; i++) {
      const spread = () => (Math.random() - 0.5) * 0.7;
      const turn = Math.random() * Math.PI * 2;
      const at = around
        ? new THREE.Vector3(spread(), 0.2, spread())
        : new THREE.Vector3(-0.25 + spread() * 0.6, 1.25 + spread() * 0.6, 0.1);
      const to = around
        ? new THREE.Vector3(Math.cos(turn) * 1.6, 0, Math.sin(turn) * 1.6)
        : new THREE.Vector3(-1.5 + spread(), 0, 0.15 + spread());
      const t = 0.62 * (0.85 + Math.random() * 0.4);
      const v = to.sub(at).divideScalar(t);
      v.y += 4.9 * t;
      this.clods.push({ at, v, size: 0.05 + Math.random() ** 2 * 0.1, age: 0 });
    }
    this.clods = this.clods.slice(-CLODS);
  }

  draw(scene: ViroSceneApi, camera: THREE.PerspectiveCamera) {
    const now = performance.now();
    const dt = Math.min(0.04, (now - this.last) / 1000);
    this.last = now;
    // Flat to the screen, as a sheet that is read has to be.
    const { x: rx, y: ry, z: rz } = this.read.setFromQuaternion(camera.quaternion, "ZYX");
    const flat: V3 = [rx, ry, rz];
    const move: Move = (name, to) => {
      const node = this.parts.get(name);
      if (!node) return;
      if (to.show !== undefined) scene.setNodeVisible(node, to.show);
      if (to.show === false) return;
      if (to.fade !== undefined) scene.setNodeOpacity(node, to.fade);
      if (to.at) scene.setNodePosition(node, ...to.at);
      if (to.turn) scene.setNodeRotation(node, ...to.turn);
      if (typeof to.size === "number") scene.setNodeScale(node, to.size, to.size, to.size);
      else if (to.size) scene.setNodeScale(node, ...to.size);
    };

    const { x, z } = this.place.position;
    const t = Date.now() * 0.001;
    const bob = Math.sin(t * 2 + this.phase) * BOB_M;
    const facing = Math.atan2(camera.position.x - x, camera.position.z - z);
    const sway = facing + Math.sin(t * 0.9) * 0.4;
    // Within one turn: the engine keeps too few digits of a larger angle, and the coin stands still.
    const spin = (t * SPIN_RATE) % (Math.PI * 2);
    move("pin", { at: [x, 0, z], show: this.place.visible });
    if (!this.place.visible) return;

    if (!this.buried) {
      const y = PIN_FLOAT_HEIGHT_M + bob;
      move("body", { at: [0, y, 0], turn: [0, this.piece ? sway : spin, 0] });
      this.shown = THREE.MathUtils.clamp(this.shown + (this.isOpen ? dt / 0.2 : -dt / 0.16), 0, 1);
      if (this.shown === 0 && !this.isOpen) {
        this.card?.fold(true);
        this.cardArt = null;
      }
      move("card", {
        show: this.shown > 0,
        fade: this.shown,
        at: [0, y + this.cardY, 0],
        turn: flat,
        size: [this.cardWidth, (this.cardWidth * CARD_H) / CARD_W, 1],
      });
      return;
    }
    this.drawSite(move, camera, now, dt, bob, facing, sway, flat);
  }

  private drawSite(
    move: Move,
    camera: THREE.PerspectiveCamera,
    now: number,
    dt: number,
    bob: number,
    facing: number,
    sway: number,
    flat: V3,
  ) {
    const { x, z } = this.place.position;
    const range = Math.max(2, Math.hypot(camera.position.x - x, camera.position.z - z));
    const span = 2 * range * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
    const tilt = Math.max(0, SEEN_FROM - Math.atan2(camera.position.y, range));
    const { stage, held } = this.way;
    const digging = stage === "dig";
    const dug = this.strokes >= DIG_STROKES;

    // The marked area, until the shovel is in the ground.
    const finding = stage === "find";
    const area = span * (finding ? AREA_WIDTH.find : AREA_WIDTH.ground);
    const beat = (now % AREA_PULSE_MS) / AREA_PULSE_MS;
    move("mark", { show: !digging, turn: [tilt, facing, 0] });
    if (!digging) {
      move("area", { size: area * (1 - held * 0.18) });
      move("pulse", { size: area * (1 + beat * 0.5), fade: 0.8 * (1 - beat) });
    }
    move("beam", { show: finding && !this.quiet, size: [area, span * AREA_BEAM, area] });
    const label = span * LABEL_WIDTH;
    move("label", {
      show: finding && !this.quiet,
      at: [0, span * 0.36, 0],
      turn: flat,
      size: [label, (label * LABEL_H) / LABEL_W, 1],
    });

    // The shovel and the earth.
    if (!digging) move("tag", { show: false });
    move("site", { show: digging, turn: [0, facing, 0] });
    if (digging) {
      this.grown = Math.min(1, this.grown + dt / GROWS_S);
      const g = this.grown - 1;
      const tall = span * SHOVEL * Math.max(0.01, 1 + 2.7 * g ** 3 + 1.7 * g ** 2);
      const moved = moveSpade(this.spade, { strokes: this.strokes, hand: this.hand }, dt);
      if (moved.threw) this.throwEarth(10);
      this.spade = moved.spade;
      const s = this.spade;
      const d = s.depth;
      const working = this.hand !== null || this.strokes > 0;
      const { position: p, rotation: r } = spadePose(s);
      const rad = Math.PI / 180;
      move("ground", { size: tall * EARTH, turn: [tilt, 0, 0] });
      move("hole", { show: d > 0.03, size: 0.35 + d * 0.65 });
      move("mound", {
        show: d < 0.5,
        size: [0.95 - d * 0.7, 0.24 * Math.max(0, 1 - d * 2) + 0.01, 0.9 - d * 0.7],
      });
      move("pile", { show: d > 0.12, size: [0.2 + d * 0.42, 0.06 + d * 0.36, 0.2 + d * 0.36] });
      move("spade", {
        show: !dug,
        size: tall,
        at: [p[0] * tall, p[1] * tall, 0],
        turn: working
          ? [r[0] * rad, r[1] * rad, r[2] * rad]
          : [0, Math.sin(now * 0.0011) * 0.75, 0.05],
      });
      move("load", { show: s.loaded && s.lift > 0.12 });
      move("tag", {
        show: !working && !dug,
        at: [0, tall * 0.92 + span * 0.035, 0],
        turn: flat,
        size: [span * 0.11, (span * 0.11 * TAG_H) / TAG_W, 1],
      });
      for (const c of this.clods) {
        c.age += dt;
        c.v.y -= 9.8 * dt;
        c.at.addScaledVector(c.v, dt);
        if (c.at.y < 0.05 && c.v.y < 0) {
          c.at.y = 0.05;
          c.v.set(0, 0, 0);
        }
      }
      this.clods = this.clods.filter((c) => c.age < 1.5);
      for (let i = 0; i < CLODS; i++) {
        const c = this.clods[i];
        move(
          `clod${i}`,
          c
            ? { show: true, at: c.at.toArray(), size: c.size * Math.min(1, (1.5 - c.age) / 0.3) }
            : { show: false },
        );
      }
    }

    // Dug out: up from the hole, fast, a little too far, and back.
    if (dug && this.outAt === null) {
      this.outAt = now;
      this.throwEarth(CLODS, true);
    }
    if (this.outAt === null || !this.piece) return move("body", { show: false });
    const t = Math.min(1, (now - this.outAt) / RISE_MS);
    const out = 1 + 2.3 * (t - 1) ** 3 + 1.3 * (t - 1) ** 2;
    const { min, max } = pieceMeshes(this.piece).box;
    const full = (span * PIECE_WIDTH) / (max[0] - min[0]);
    const clear = -min[1] * full + span * 0.03;
    move("body", {
      show: true,
      at: [0, 0.1 + (clear - 0.1) * out + bob * 0.3, 0],
      turn: [0, sway, 0],
      size: Math.max(0.05, full * (0.08 + 0.92 * out)),
    });
  }
}
