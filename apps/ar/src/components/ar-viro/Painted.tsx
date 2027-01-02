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
    const texture = scene.createSourceTexture(true);
    scene.setMaterialLightingModel(material, ViroLightingModel.Constant);
    scene.setMaterialCullMode(material, ViroCullMode.None);
    if (overAll) scene.setMaterialReadsFromDepthBuffer(material, false);
    if (glows) scene.setMaterialBlendMode(material, ViroBlendMode.Add);
    if (overAll || glows || !mesh) scene.setMaterialWritesToDepthBuffer(material, false);
    const show = () => scene.updateTextureFromSource(texture, painting.canvas);
    show();
    scene.setMaterialTexture(material, ViroTextureChannel.Diffuse, texture);
    scene.setGeometryMaterial(geometry.current, material);
    painting.onPaint = show;
    return () => {
      painting.onPaint = null;
      scene.destroyMaterial(material);
      scene.destroyTexture(texture);
    };
  }, [scene, painting, mesh, overAll, glows]);
  return null;
}
