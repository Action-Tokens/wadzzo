import type { ViroHandle } from "@reactvision/viro-web-renderer";
import {
  ViroBlendMode,
  ViroCullMode,
  ViroLightingModel,
  ViroTextureChannel,
} from "@reactvision/viro-web-renderer";
import { useEffect, useRef } from "react";

import type { Painting } from "~/lib/ar/viro/body";
import { useViroNode, useViroScene } from "~/lib/ar/viro/engine";
import type { Mesh } from "~/lib/ar/viro/meshes";

type Scene = ReturnType<typeof useViroScene>;
/** Each painting is one texture, however many pins show it. */
const textures = new WeakMap<Painting, { scene: Scene; texture: ViroHandle; users: number }>();

function shareTexture(scene: Scene, painting: Painting) {
  let held = textures.get(painting);
  if (held?.scene !== scene) {
    const texture = scene.createSourceTexture(true);
    held = { scene, texture, users: 0 };
    textures.set(painting, held);
    painting.onPaint = () => scene.updateTextureFromSource(texture, painting.canvas);
    painting.onPaint();
  }
  held.users++;
  return held;
}

function leaveTexture(
  painting: Painting,
  held: { scene: Scene; texture: ViroHandle; users: number },
) {
  if (--held.users > 0) return;
  if (textures.get(painting) === held) {
    textures.delete(painting);
    painting.onPaint = null;
  }
  held.scene.destroyTexture(held.texture);
}

/**
 * A canvas shown in the scene: on `mesh`, or on an upright sheet one metre each way. ReactVision's own `ViroImage` takes an address only and keeps every picture it was ever
 * given, and a card is painted anew at every metre walked.
 */
export function Painted({
  painting,
  mesh,
  onNodeHandle,
  order,
  overAll = false,
  glows = false,
}: {
  painting: Painting;
  mesh?: Mesh;
  onNodeHandle?: (handle: ViroHandle) => void;
  order?: number;
  /** Never behind anything. */
  overAll?: boolean;
  /** Light rather than paint: it brightens what is behind it. */
  glows?: boolean;
}) {
  const scene = useViroScene();
  const geometry = useRef<ViroHandle>(0);
  useViroNode({ onNodeHandle, renderingOrder: order }, (s) => {
    geometry.current = mesh
      ? s.createGeometry(
          mesh.vertices.flat(),
          mesh.normals.flat(),
          mesh.texcoords.flat(),
          mesh.triangleIndices.flat(),
        )
      : s.createSurface(1, 1);
    return geometry.current;
  });
  useEffect(() => {
    const material = scene.createMaterial();
    const held = shareTexture(scene, painting);
    scene.setMaterialLightingModel(material, ViroLightingModel.Constant);
    scene.setMaterialCullMode(material, ViroCullMode.None);
    if (overAll) scene.setMaterialReadsFromDepthBuffer(material, false);
    if (glows) scene.setMaterialBlendMode(material, ViroBlendMode.Add);
    if (overAll || glows || !mesh) scene.setMaterialWritesToDepthBuffer(material, false);
    scene.setMaterialTexture(material, ViroTextureChannel.Diffuse, held.texture);
    scene.setGeometryMaterial(geometry.current, material);
    return () => {
      scene.destroyMaterial(material);
      leaveTexture(painting, held);
    };
  }, [scene, painting, mesh, overAll, glows]);
  return null;
}
