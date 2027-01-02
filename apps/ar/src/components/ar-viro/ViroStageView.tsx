import { ViroWebRenderer } from "@reactvision/viro-web-renderer";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { PinNodes } from "~/components/ar-viro/PinNodes";
import { ViroAmbientLight, ViroDirectionalLight, VIRO_ASSETS } from "~/lib/ar/viro";
import {
  resetMaterialCache,
  ViroParentNodeContext,
  ViroRendererContext,
} from "~/lib/ar/viro/engine";
import { seeThrough } from "~/lib/ar/viro/canvas";
import type { ViroStage } from "~/lib/ar/viro/stage";

const NOTHING: ReturnType<ViroStage["list"]> = [];

/**
 * ReactVision's picture for the AR screen: the pins, over the camera's video, and nothing else; every
 * button and word stays the screen's own. It takes the place of `ViroARSceneNavigator`, which
 * would open the camera a second time and wait for its tracker (see `ViroStage`).
 */
export default function ViroStageView({
  stage,
  onReady,
  onFailed,
}: {
  stage: ViroStage;
  onReady: () => void;
  onFailed: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<{ renderer: ViroWebRenderer; root: number } | null>(null);
  const failed = useRef(onFailed);
  const ready = useRef(onReady);
  useEffect(() => {
    failed.current = onFailed;
    ready.current = onReady;
  }, [onFailed, onReady]);

  useEffect(() => {
    let left = false;
    let made: ViroWebRenderer | null = null;
    seeThrough(canvas.current!);
    ViroWebRenderer.create({
      canvas: canvas.current!,
      assetBaseUrl: VIRO_ASSETS,
      maxPixelRatio: 2,
      onAbort: () => !left && failed.current(),
    })
      .then((renderer) => {
        if (left) return renderer.dispose();
        made = renderer;
        renderer.scene.setHDREnabled?.(false);
        stage.attach(renderer);
        setEngine({ renderer, root: renderer.scene.getRootNode() });
        ready.current();
      })
      .catch((err: unknown) => {
        console.error("ReactVision couldn't start:", err);
        if (!left) failed.current();
      });
    return () => {
      left = true;
      stage.detach();
      made?.dispose();
      resetMaterialCache();
    };
  }, [stage]);

  useEffect(() => {
    if (!engine || !canvas.current) return;
    const watch = new ResizeObserver(() => engine.renderer.resize());
    watch.observe(canvas.current);
    engine.renderer.resize();
    return () => watch.disconnect();
  }, [engine]);

  const bodies = useSyncExternalStore(stage.listen, stage.list, () => NOTHING);
  return (
    <>
      <canvas ref={canvas} className="absolute inset-0 z-10 h-full w-full" />
      {engine && (
        <ViroRendererContext.Provider value={engine.renderer}>
          <ViroParentNodeContext.Provider value={engine.root}>
            <ViroAmbientLight color="#ffffff" intensity={550} />
            <ViroDirectionalLight color="#ffffff" direction={[-0.4, -1, -0.5]} intensity={700} />
            {bodies.map((b) => (
              <PinNodes key={b.id} body={b} />
            ))}
          </ViroParentNodeContext.Provider>
        </ViroRendererContext.Provider>
      )}
    </>
  );
}
