import * as THREE from "three";

/** Small helpers every game builds its set with. */
export const TAU = Math.PI * 2;
export const clamp = THREE.MathUtils.clamp;
export const rand = (min: number, max: number) => min + Math.random() * (max - min);
export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** An angle as the shortest turn, -PI..PI. */
export const shortTurn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export const ease = {
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
};

export const COLOR = {
  gold: 0xd9ad55,
  silver: 0xd3d8dc,
  bronze: 0xb8773a,
  steel: 0x6f767e,
  brass: 0xc9a25a,
  chrome: 0xe6e9ec,
  gunmetal: 0x3a3f45,
  glow: 0x58e08a,
  lime: 0x8ff0b4,
} as const;

export const FONT = 'Bahnschrift, "DIN Alternate", "Segoe UI", system-ui, sans-serif';

export const metal = (
  color: number,
  roughness = 0.3,
  extra: THREE.MeshStandardMaterialParameters = {},
) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness, ...extra });

export const matte = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });

export function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  parent: THREE.Object3D,
  x = 0,
  y = 0,
  z = 0,
) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** A texture painted on a canvas. */
export function painted(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
  { repeat = 0, srgb = true } = {},
) {
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  draw(canvas.getContext("2d")!);
  const t = new THREE.CanvasTexture<HTMLCanvasElement>(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

/** Brushed metal, as a roughness map. */
export const brushed = (repeat = 1) =>
  painted(
    256,
    256,
    (g) => {
      g.fillStyle = "#808080";
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 900; i++) {
        const n = (Math.random() * 255) | 0;
        g.fillStyle = `rgba(${n},${n},${n},.16)`;
        g.fillRect(rand(-100, 256), rand(0, 256), rand(20, 190), 1);
      }
    },
    { repeat, srgb: false },
  );

const UP = v3(0, 1, 0);

/** A straight cord between two points, stretched into place with `stretch`. */
export const cord = (radius: number, material: THREE.Material, parent: THREE.Object3D) =>
  mesh(new THREE.CylinderGeometry(radius, radius, 1, 10), material, parent);

export function stretch(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  const len = d.length() || 1e-4;
  m.position.copy(a).addScaledVector(d, 0.5);
  m.scale.set(1, len, 1);
  m.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
}

/** Frees everything the scene put on the graphics card. */
export function disposeScene(scene: THREE.Object3D) {
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of [m.material ?? []].flat() as THREE.MeshStandardMaterial[]) {
      mat.map?.dispose();
      mat.roughnessMap?.dispose();
      mat.dispose();
    }
  });
}
