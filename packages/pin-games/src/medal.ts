import * as THREE from "three";

import type { Rarity } from "@wadzzo/ar-core/ar/types";

import { COLOR, FONT, mesh, metal, painted } from "./kit";

const RIM: Record<Rarity, number> = {
  common: COLOR.silver,
  rare: COLOR.bronze,
  epic: COLOR.gold,
  legendary: COLOR.gold,
  mythic: COLOR.chrome,
};

/**
 * The pin as a medal about 2 units wide: its own picture on the face, a metal rim by rarity. The
 * picture arrives when it arrives; until then (or if it can't load) the face shows the pin's
 * first letter.
 */
export function createMedal(pin: { title: string; imageUrl?: string | null; rarity?: Rarity }) {
  const group = new THREE.Group();
  const rim = metal(RIM[pin.rarity ?? "common"], 0.24);

  const body = mesh(new THREE.CylinderGeometry(1, 1, 0.24, 72), rim, group);
  body.rotation.x = Math.PI / 2;

  const S = 512;
  const face: THREE.CanvasTexture<HTMLCanvasElement> = painted(S, S, (g) => {
    g.fillStyle = "#123c2a";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#f1e6cc";
    g.font = `700 260px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText([...pin.title.trim()][0]?.toUpperCase() ?? "?", S / 2, S / 2 + 12);
  });
  const material = new THREE.MeshPhysicalMaterial({
    map: face,
    roughness: 0.62,
    metalness: 0.15,
    clearcoat: 0.35,
    clearcoatRoughness: 0.3,
  });
  mesh(new THREE.CircleGeometry(0.9, 64), material, group, 0, 0, 0.125);
  const back = mesh(new THREE.CircleGeometry(0.9, 64), material, group, 0, 0, -0.125);
  back.rotation.y = Math.PI;
  for (const z of [0.13, -0.13])
    mesh(new THREE.TorusGeometry(0.93, 0.045, 10, 90), rim, group, 0, 0, z);

  let gone = false;
  if (pin.imageUrl) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (gone || !img.width || !img.height) return;
      const g = face.image.getContext("2d")!;
      const k = S / Math.min(img.width, img.height);
      g.fillStyle = "#0b0f0d"; // behind a see-through logo
      g.fillRect(0, 0, S, S);
      g.drawImage(
        img,
        (S - img.width * k) / 2,
        (S - img.height * k) / 2,
        img.width * k,
        img.height * k,
      );
      face.needsUpdate = true;
    };
    img.src = pin.imageUrl;
  }
  return {
    group,
    face,
    dispose() {
      gone = true;
    },
  };
}
