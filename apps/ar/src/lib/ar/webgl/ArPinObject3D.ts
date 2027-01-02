import * as THREE from "three";

import { PIN_SCALE } from "../pinSize";
import { pinStatus } from "@wadzzo/ar-core/ar/rarity";
import type { Look } from "@wadzzo/ar-core/ar/seek";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import { imageOrPlatform } from "@wadzzo/platform/branding";
import { formatDistance } from "@wadzzo/platform/units";

import type { HuntPiece } from "../hunts";
import { Approach } from "../stage/approach";
import type { ArBody } from "../stage/types";
import { CARD_H, CARD_W, drawPinCard, loadCardArt } from "./card";
import { DigSite, type ShovelHand } from "./digSite";
import { createPieceMesh } from "./puzzlePiece";
import { RARITY_HSL } from "./rarityColor";

/**
 * Real-world size of a pin, in metres. A 2.7 m disc — bigger than a real coin
 * has any business being, deliberately: this is the size the pin actually
 * needs to read clearly and stay tappable at typical AR viewing/capture
 * distances (a handful of metres, seen through a phone's field of view), not
 * the size a physical collectible of this shape would be. It replaced a
 * `radius = 5` inherited from bandfan — a ten-metre coin, the width of a
 * house — and has been sized up twice since as the visible-and-legible bar
 * moved: this app is used outdoors in daylight glare on a small screen, where
 * "technically visible" and "actually easy to spot and hit" are different
 * bars.
 *
 * Everything else that has a size — the card, the bob — is
 * expressed as a multiple of this, so the whole pin stays in proportion if
 * it's ever retuned again.
 */
export const PIN_RADIUS_M = 1.35 * PIN_SCALE;
export const PIN_THICKNESS_M = 0.26 * PIN_SCALE;

/** How long a piece takes to come out of its hole, ms. */
export const RISE_MS = 950;
/** How much of the screen's width a dug-out piece fills, however far off its hole is. */
const PIECE_WIDTH = 0.72;

/**
 * How high a coin's middle is, metres: its foot just clears the ground. Lower, it was drawn below
 * the ground, and the eye read that as standing much nearer than it does.
 */
export const PIN_FLOAT_HEIGHT_M = 1.65 * PIN_SCALE;

/**
 * Coin spin, radians/second. A third of bandfan's own `AR-Coin.tsx` rate
 * (0.5 rad/s, a full turn every ~12.6s) — this pin renders noticeably larger
 * than bandfan's, and at the original speed spent a good chunk of every
 * rotation edge-on, a thin sliver rather than a readable image. ~37.7s per
 * turn keeps the same motion, just unhurried enough to actually look at.
 */
const SPIN_RATE = 0.5 / 3;

/**
 * Card canvas pixels, and how wide the card hangs in the world, in metres.
 * `CARD_W`/`CARD_H` are the canvas's actual pixel resolution — what
 * `drawCard()` lays text out against — and don't change with world size;
 * `CARD_WORLD_W` is purely how large that same rendered texture is displayed
 * at, so scaling it up doesn't affect text wrapping or blur the type, it just
 * makes the whole card bigger and easier to read from further away.
 */
const CARD_WORLD_W = PIN_RADIUS_M * 5.2;

/**
 * ── ArPinObject3D ──────────────────────────────────────────────────────────
 *
 * A real 3D object for one pin: a slowly spinning coin at true human scale,
 * textured with the pin's own image, floating above the
 * ground with an information card hanging beside it. Adapted from bandfan's
 * `ARCoin` for the AR app's actual pin shape.
 *
 * The coin carries only what it can say without words — rarity in its edge
 * colour, and a dimmed, inert finish when a pin isn't collectible. It used to
 * wear a padlock badge too; that's gone, because a symbol stuck on an object
 * can say *that* something is wrong but never *why*, and the card right next
 * to it has room to explain. Anything that needs a sentence belongs there.
 */
export class ArPinObject3D implements ArBody {
  private mesh: THREE.Mesh;
  private pin: ArPin;
  /** Rest height of the coin, so the bob can be measured against it. */
  private baseY = 0;

  private cardSprite: THREE.Sprite | null = null;
  private cardCanvas: HTMLCanvasElement | null = null;
  private cardArt: HTMLImageElement | null = null;
  private cardTexture: THREE.CanvasTexture | null = null;
  private isOpen = false;
  /** Last distance painted onto the card, metres, rounded. */
  private distanceM: number | null = null;
  private inRange = false;
  /** A piece still to be found is buried: its mound, hole and label (docs/hunts). */
  private hushed = false;
  private site: DigSite | null = null;
  private way: Approach;
  /** When it came out of the ground. */
  private outAt: number | null = null;
  /** How far below its place it is while it comes out, metres. */
  private sink = 0;

  /** With `piece` the pin is a hunt's next spot, drawn as its puzzle piece instead of a coin. */
  constructor(
    pin: ArPin,
    readonly piece: HuntPiece | null = null,
  ) {
    this.pin = pin;
    this.mesh = piece ? this.createPuzzlePiece(piece) : this.createCoinMesh();
    this.way = new Approach(this.mesh.position);
    if (piece && pinStatus(pin) === "collectible") {
      this.site = new DigSite();
      this.mesh.add(this.site.group);
      this.showPiece(false);
      this.nameSite();
    }
  }

  /** Whether it has to be dug up, or has been just now. */
  get buried() {
    return this.site !== null;
  }
  get quiet() {
    return this.hushed;
  }
  set quiet(quiet: boolean) {
    this.hushed = quiet;
    if (this.site) this.site.quiet = quiet;
  }

  /** Its shovel is in the ground in front of the fan. */
  get diggable() {
    return this.buried && this.stage === "dig";
  }

  get stage() {
    return this.way.stage;
  }

  get home() {
    return this.way.home;
  }

  approach(look: Look | null, dt: number, eye: THREE.Vector3, ahead: THREE.Vector3) {
    if (!this.site || this.outAt !== null) return;
    this.way.step(look, dt, eye, ahead);
    this.site.setStage(this.way.stage, this.way.held);
  }

  setStrokes(strokes: number, hand: ShovelHand | null) {
    this.site?.setStrokes(strokes, hand);
  }

  /** The piece itself; what hangs on it (the mound, the label) shows either way. */
  private showPiece(visible: boolean) {
    for (const m of this.mesh.material as THREE.Material[]) m.visible = visible;
  }

  private nameSite() {
    if (!this.site || !this.piece) return;
    const { index, count, joined, title } = this.piece;
    const which = joined ? `Piece ${index + 1} of ${count}` : title;
    this.site.setLabel(
      this.inRange ? "Dig here" : "Treasure ahead",
      this.distanceM === null ? which : `${which} · ${formatDistance(this.distanceM)}`,
    );
  }

  // ── Puzzle piece (docs/hunts) ──────────────────────────────────────────

  private createPuzzlePiece(piece: HuntPiece): THREE.Mesh {
    const mesh = createPieceMesh({
      piece,
      brandImage: this.pin.brandImageUrl,
      size: PIN_RADIUS_M * 2.1,
      depth: PIN_THICKNESS_M,
    });
    mesh.userData.pinId = this.pin.id;
    this.addFloatingAnimation(mesh);
    return mesh;
  }

  // ── Coin ───────────────────────────────────────────────────────────────

  private createCoinMesh(): THREE.Mesh {
    const radius = PIN_RADIUS_M;
    const thickness = PIN_THICKNESS_M;
    const geometry = new THREE.CylinderGeometry(radius, radius, thickness, 32);
    geometry.rotateX(Math.PI / 2);

    const [h, s, l] = RARITY_HSL[this.pin.rarity];
    // Locked and depleted pins read as inert metal rather than the bright
    // rarity colour — the same "this isn't active" cue `StatusBadge` gives
    // in the 2D UI, carried over to an object you can walk around.
    const status = pinStatus(this.pin);
    const active = status === "collectible";
    const edgeColor = new THREE.Color().setHSL(
      h / 360,
      active ? s : s * 0.25,
      active ? l : Math.min(l, 0.32),
    );

    const edgeMaterial = new THREE.MeshStandardMaterial({
      color: edgeColor,
      roughness: 0.3,
      metalness: 0.75,
      emissive: edgeColor,
      emissiveIntensity: active ? 0.35 : 0.08,
    });

    const faceTexture = this.loadFaceTexture();
    const faceMaterial = new THREE.MeshStandardMaterial({
      map: faceTexture,
      roughness: 0.35,
      metalness: 0.5,
      emissive: 0x222222,
      emissiveIntensity: 0.25,
    });

    // [edge, front, back] — the order CylinderGeometry's material groups
    // expect.
    const mesh = new THREE.Mesh(geometry, [edgeMaterial, faceMaterial, faceMaterial]);
    mesh.userData.pinId = this.pin.id;
    this.addFloatingAnimation(mesh);
    return mesh;
  }

  /** Canvas fallback drawn immediately; swapped for the real image once loaded. */
  private loadFaceTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const [h, s, l] = RARITY_HSL[this.pin.rarity];
      const gradient = ctx.createLinearGradient(0, 0, 256, 256);
      gradient.addColorStop(0, `hsl(${h} ${s * 100}% ${Math.max(l * 100 - 15, 10)}%)`);
      gradient.addColorStop(1, `hsl(${h} ${s * 100}% ${Math.min(l * 100 + 10, 90)}%)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);

      const initials = this.pin.brandName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase() ?? "")
        .join("");
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 96px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initials || "?", 128, 128);
    }
    const fallback = new THREE.CanvasTexture(canvas);
    rotateFaceTexture(fallback);

    // A coin shows the brand's picture, else the platform's logo; the pin's own is on its card.
    // Proxied for CORS, same reasoning as
    // `pages/api/proxy-image`.
    const loader = new THREE.TextureLoader();
    loader.crossOrigin = "anonymous";
    const apply = (texture: THREE.Texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      rotateFaceTexture(texture);
      const materials = this.mesh.material;
      if (Array.isArray(materials)) {
        for (const m of [materials[1], materials[2]]) {
          const mat = m as THREE.MeshStandardMaterial | undefined;
          if (mat) {
            mat.map = texture;
            mat.needsUpdate = true;
          }
        }
      }
    };
    // pin → brand → platform: if the server's pick can't be fetched, show the
    // platform's own mark (a local file, so no proxy) before the initials.
    const platformMark = imageOrPlatform();
    const proxied = `/api/proxy-image?url=${encodeURIComponent(imageOrPlatform(this.pin.brandImageUrl))}`;
    loader.load(proxied, apply, undefined, () => {
      loader.load(platformMark, apply, undefined, () => {
        // Fallback canvas texture is already applied — nothing more to do.
      });
    });

    return fallback;
  }

  private addFloatingAnimation(mesh: THREE.Mesh) {
    // Desynced so a cluster doesn't bob in unison; pins on one spot do, so their coins don't cut
    // through each other.
    const phase = ((this.pin.lat + this.pin.lng) * 1e6) % (Math.PI * 2);
    // `baseY` is captured lazily, on the *first tick*, rather than here —
    // this runs from the constructor, before the caller has had a chance to
    // position the mesh via `locar.add()`. Capturing `mesh.position.y`
    // synchronously here would always read the THREE.Object3D default (0),
    // and every frame after would then re-centre the bob on the ground
    // instead of on `PIN_FLOAT_HEIGHT_M` — a pin bobbing at camera-eye
    // height's opposite end, foreshortened almost edge-on from above, which
    // is exactly what reads as "warped" or "not really moving" rather than
    // as a coin gently floating in front of you. `requestAnimationFrame`
    // never fires before the synchronous code that scheduled it finishes, so
    // by the first tick `locar.add()` has already run and `position.y` holds
    // the real value.
    let baseYSet = false;
    const tick = () => {
      if (!baseYSet) {
        this.baseY = mesh.position.y;
        baseYSet = true;
      }
      const t = Date.now() * 0.001;
      // Bob amplitude scaled to the object, not left at the 0.3 m that suited
      // a ten-metre coin — a 1.2 m disc heaving 60 cm reads as bouncing.
      mesh.position.y = this.baseY - this.sink + Math.sin(t * 2 + phase) * PIN_RADIUS_M * 0.18;
      // Bandfan's own coin spin (`AR-Coin.tsx`'s `addFloatingAnimation`):
      // `rotation.y = originalRotationY + time * 0.5`, a full turn every
      // ~12.6s. This is the same formula, at a third of that rate — a full
      // turn every ~37.7s — since a coin the size this one now renders at
      // spends noticeably longer edge-on at bandfan's original speed.
      // Deliberately independent of camera position, matching bandfan
      // exactly: every coin turns in sync on the same world clock, rather
      // than each one separately tracking whoever's looking at it.
      // A puzzle piece faces you instead (`update`): it has a front to look at.
      if (!this.piece) mesh.rotation.y = t * SPIN_RATE;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  private raf: number | null = null;

  // ── In-world billboard card ────────────────────────────────────────────

  /**
   * The pin's information, drawn to a canvas and hung in the world above the
   * coin — bandfan's approach, with wadzzo's own fields.
   *
   * It lives in the scene rather than in the HUD so it belongs to the object:
   * it sits at the coin's position, shares its perspective, and shrinks with
   * distance. A panel pinned to the bottom of the screen describes a pin; this
   * one is attached to it.
   *
   * Drawn at 2x the sprite's nominal pixel size so text stays crisp when a
   * pin is close and the card fills a good part of the frame.
   */
  private createCardSprite() {
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    this.cardCanvas = canvas;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.cardTexture = texture;

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      depthTest: false, // always legible, never half-buried in its own coin
    });

    this.cardSprite = new THREE.Sprite(material);
    this.cardSprite.scale.set(CARD_WORLD_W, CARD_WORLD_W * (CARD_H / CARD_W), 1);
    // Clear of the coin and its bob, in the pin's own local space.
    this.cardSprite.position.set(0, PIN_RADIUS_M * 2.4, 0);
    this.cardSprite.visible = false;
    this.cardSprite.renderOrder = 10;
    this.mesh.add(this.cardSprite);

    this.drawCard();
    loadCardArt(this.pin, (art) => {
      this.cardArt = art;
      this.drawCard();
    });
  }

  /** Repaint the card. Cheap enough to call when the distance text changes. */
  private drawCard() {
    const ctx = this.cardCanvas?.getContext("2d");
    if (!ctx) return;
    drawPinCard(ctx, this.pin, this.piece, this.distanceM, this.inRange, this.cardArt);
    if (this.cardTexture) this.cardTexture.needsUpdate = true;
  }

  /**
   * Feed the card the two things that change as someone walks around: how far
   * away the pin is, and whether that's close enough to take. Repaints only
   * when the displayed text would actually differ, so this can be called every
   * frame without redrawing a canvas 60 times a second.
   */
  setRangeInfo(distanceM: number, inRange: boolean) {
    const rounded = Math.round(distanceM);
    if (rounded === this.distanceM && inRange === this.inRange) return;
    this.distanceM = rounded;
    this.inRange = inRange;
    if (this.cardSprite) this.drawCard();
    this.nameSite();
  }

  open() {
    if (this.site || this.isOpen || this.piece?.joined) return;
    // Made when first opened: a hundred cards at once are more than a phone's memory holds.
    if (!this.cardSprite) this.createCardSprite();
    if (!this.cardSprite) return;
    this.isOpen = true;
    this.cardSprite.visible = true;
    animateOpacity(this.cardSprite.material, 0, 1, 200);
  }

  close() {
    if (!this.cardSprite || !this.isOpen) return;
    this.isOpen = false;
    const sprite = this.cardSprite;
    animateOpacity(sprite.material, sprite.material.opacity, 0, 160, () => {
      sprite.visible = false;
    });
  }

  isCardOpen(): boolean {
    return this.isOpen;
  }

  // ── Per-frame ──────────────────────────────────────────────────────────

  /**
   * Hang the card just over the coin, `width` metres wide and its foot no higher than `top` metres
   * over the coin's middle, so it's on the screen near a big coin too.
   */
  placeCard(width: number, foot: number) {
    if (!this.cardSprite) return;
    const size = this.mesh.scale.x;
    const height = width * (CARD_H / CARD_W);
    this.cardSprite.scale.set(width / size, height / size, 1);
    this.cardSprite.position.y = (foot + height / 2) / size;
  }

  /** Whether the ray meets this pin's open card: reading it keeps the pin chosen. */
  aimedAtCard(raycaster: THREE.Raycaster) {
    if (!this.isOpen || !this.cardSprite) return false;
    const hits: THREE.Intersection[] = [];
    this.cardSprite.raycast(raycaster, hits);
    return hits.length > 0;
  }

  update(camera: THREE.PerspectiveCamera) {
    // The card is a Sprite, so three.js already faces it at the camera every
    // frame — nothing to do for it here. The coin's own rotation is a free
    // spin driven entirely by `addFloatingAnimation`'s own clock, matching
    // bandfan. A puzzle piece faces the viewer, swaying a little.
    if (this.piece) {
      const { x, z } = this.mesh.position;
      this.mesh.rotation.y =
        Math.atan2(camera.position.x - x, camera.position.z - z) +
        Math.sin(Date.now() * 0.0009) * 0.4;
    }
    if (this.site) this.updateSite(this.site, camera);
  }

  /** The piece's own size, before it is scaled. */
  private get box() {
    const { geometry } = this.mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    return geometry.boundingBox!;
  }

  /** The site stays on the ground while the piece over it bobs, turns and, dug out, rises and grows. */
  private updateSite(site: DigSite, camera: THREE.PerspectiveCamera) {
    if (site.dug && this.outAt === null) {
      this.outAt = performance.now();
      this.showPiece(true);
    }
    const { x, z } = this.mesh.position;
    const range = Math.max(2, Math.hypot(camera.position.x - x, camera.position.z - z));
    const span = 2 * range * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;

    let size = 1;
    if (this.outAt !== null) {
      const t = Math.min(1, (performance.now() - this.outAt) / RISE_MS);
      // Up fast, a little too far, and back.
      const out = 1 + 2.3 * (t - 1) ** 3 + 1.3 * (t - 1) ** 2;
      const { min, max } = this.box;
      const full = (span * PIECE_WIDTH) / (max.x - min.x);
      size = Math.max(0.05, full * (0.08 + 0.92 * out));
      // Out of the hole: from in the earth to standing just clear of it.
      const clear = -min.y * full + span * 0.03;
      this.sink = PIN_FLOAT_HEIGHT_M - (0.1 + (clear - 0.1) * out);
    }
    this.mesh.scale.setScalar(size);
    site.group.scale.setScalar(1 / size);
    site.group.position.y = -this.mesh.position.y / size;
    // Its front to the viewer, whatever the piece over it does.
    site.group.rotation.y =
      Math.atan2(camera.position.x - x, camera.position.z - z) - this.mesh.rotation.y;
    site.update(span, Math.atan2(camera.position.y, range));
  }

  getMesh(): THREE.Mesh {
    return this.mesh;
  }

  getPin(): ArPin {
    return this.pin;
  }

  dispose() {
    if (this.raf != null) cancelAnimationFrame(this.raf);
    // Out of the scene too: a hunt goes on after a capture, so what was taken must go.
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    const materials = Array.isArray(this.mesh.material) ? this.mesh.material : [this.mesh.material];
    for (const m of materials) m.dispose();
    this.site?.dispose();

    // A puzzle piece's face carries a picture.
    if (this.piece) for (const m of materials) (m as THREE.MeshStandardMaterial).map?.dispose();

    if (this.cardSprite) {
      this.cardSprite.material.map?.dispose();
      this.cardSprite.material.dispose();
    }
  }
}

// ── Canvas helpers ─────────────────────────────────────────────────────────

/**
 * Rotate a coin face texture 90° around its own centre.
 *
 * `CylinderGeometry`'s cap UVs aren't oriented the way a flat image maps onto
 * a coin face intuitively — without this, any texture applied to the cap
 * renders sideways, regardless of what's actually drawn in it (a loaded
 * photo, or the canvas-drawn initials fallback below both need it equally,
 * since the misorientation comes from the geometry's own UV layout, not
 * from either texture's content). Ported directly from bandfan's
 * `AR-Coin.tsx`, which applies the identical correction to the identical
 * geometry (same `CylinderGeometry(radius, radius, thickness, 32)` +
 * `rotateX(Math.PI / 2)` construction) — this file's own coin never carried
 * it over when it was adapted, which is what made every pin's image render
 * rotated a quarter turn.
 */
function rotateFaceTexture(texture: THREE.Texture) {
  texture.center.set(0.5, 0.5);
  texture.rotation = Math.PI / 2;
}

function animateOpacity(
  material: THREE.SpriteMaterial,
  from: number,
  to: number,
  duration: number,
  onDone?: () => void,
) {
  const start = Date.now();
  const tick = () => {
    const t = Math.min((Date.now() - start) / duration, 1);
    material.opacity = from + (to - from) * t;
    if (t < 1) requestAnimationFrame(tick);
    else onDone?.();
  };
  tick();
}
