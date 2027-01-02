import * as THREE from "three";

import type { DigStage } from "@wadzzo/ar-core/ar/seek";

/** The marked area's width as a share of the screen's: where the spot is, and in front of the fan. */
export const AREA_WIDTH = { find: 0.5, ground: 0.62 } as const;
/** The light over it, as a share of the screen's width. */
export const AREA_BEAM = 1.5;
export const AMBER = "#ffb629";
export const AREA_PULSE_MS = 1_600;

export function drawing(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx);
  return canvas;
}

function texture(canvas: HTMLCanvasElement) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** The dashed ring with its X. */
export const crossPicture = () =>
  drawing(512, 512, (ctx) => {
    const glow = ctx.createRadialGradient(256, 256, 40, 256, 256, 250);
    glow.addColorStop(0, "rgba(255,182,41,0.5)");
    glow.addColorStop(1, "rgba(255,182,41,0.1)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(256, 256, 236, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineCap = "round";
    const strokes = (color: string, wide: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = wide;
      ctx.setLineDash([62, 44]);
      ctx.beginPath();
      ctx.arc(256, 256, 226, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = wide * 1.7;
      ctx.beginPath();
      ctx.moveTo(176, 176);
      ctx.lineTo(336, 336);
      ctx.moveTo(336, 176);
      ctx.lineTo(176, 336);
      ctx.stroke();
    };
    // An edge round it, to be seen on light ground too.
    strokes("rgba(42,22,2,0.75)", 28);
    strokes(AMBER, 17);
  });
/** The light over it, fading upwards. */
export const beamPicture = () =>
  drawing(4, 128, (ctx) => {
    const up = ctx.createLinearGradient(0, 128, 0, 0);
    up.addColorStop(0, "rgba(255,196,84,0.85)");
    up.addColorStop(0.35, "rgba(255,196,84,0.35)");
    up.addColorStop(1, "rgba(255,196,84,0)");
    ctx.fillStyle = up;
    ctx.fillRect(0, 0, 4, 128);
  });

/**
 * The area a hunt's piece is buried in, before the shovel is in the ground (docs/hunts): a dashed
 * ring with the treasure map's X on the ground, under a light to be seen from afar.
 */
export class AreaMark {
  readonly group = new THREE.Group();
  private flat = new THREE.Group();
  private pulse: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private area: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  quiet = false;
  private beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    const cross = texture(crossPicture());
    const light = texture(beamPicture());
    const material = (map: THREE.Texture | null) =>
      new THREE.MeshBasicMaterial({
        map,
        color: map ? 0xffffff : AMBER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    this.area = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material(cross));
    this.pulse = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.48, 48), material(null));
    for (const m of [this.area, this.pulse]) {
      m.rotation.x = -Math.PI / 2;
      this.flat.add(m);
    }
    this.pulse.position.y = 0.01;
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.3, 1, 32, 1, true).translate(0, 0.5, 0),
      material(light),
    );
    this.group.add(this.flat, this.beam);
  }

  /** `span` is how many metres the screen is wide there; `tilt` turns it up to be seen from afar. */
  update(span: number, tilt: number, stage: DigStage, held: number) {
    const finding = stage === "find";
    const width = span * (finding ? AREA_WIDTH.find : AREA_WIDTH.ground);
    const now = performance.now();
    this.flat.rotation.x = tilt;
    // It draws together as the step is held.
    this.area.scale.setScalar(width * (1 - held * 0.18));
    this.area.rotation.z = finding ? 0 : now * 0.0004;
    const t = (now % AREA_PULSE_MS) / AREA_PULSE_MS;
    this.pulse.scale.setScalar(width * (1 + t * 0.5));
    this.pulse.material.opacity = 0.8 * (1 - t);
    this.beam.visible = finding && !this.quiet;
    this.beam.scale.set(width, span * AREA_BEAM, width);
    this.beam.material.opacity = 0.75 + 0.25 * Math.sin(now * 0.004);
  }

  dispose() {
    for (const m of [this.area, this.pulse, this.beam]) {
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
    }
  }
}
