"use client";

import { useState } from "react";

import { InAppFrame, LayersButton, MapLayers, ViewSwitch } from "~/components/map/LayerSheet";
import { BottomSheet } from "~/components/ui/BottomSheet";
import type { useBrandLayers } from "~/lib/ar/brand-layers";

type BrandLayers = ReturnType<typeof useBrandLayers>;

/**
 * A brand map's Layers button and its sheet (docs/layers, brand pages), as on the fan map:
 * regular drops (on at first) and the brand's layers (off at first), an eye each. What's on shows
 * on the page's map and in its drops list. Nothing when the brand has no layers.
 */
export function BrandLayerSheetButton({ layers }: { layers: BrandLayers }) {
  const [open, setOpen] = useState(false);
  if (layers.chips.length === 0) return null;
  return (
    <>
      <LayersButton on={layers.view.layers.length} onClick={() => setOpen(true)} />
      <InAppFrame>
        <BottomSheet open={open} onClose={() => setOpen(false)} labelledBy="brand-layers-title">
          <div className="flex max-h-[calc(86dvh-2rem)] flex-col pt-1 pb-3">
            <div className="flex items-center gap-3 px-5">
              <h2
                id="brand-layers-title"
                className="font-hud text-ar-text flex-1 text-[16px] font-bold"
              >
                Layers
              </h2>
              <ViewSwitch />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <MapLayers
                layers={layers.chips.map((c) => ({ ...c, pinCount: c.count }))}
                loading={layers.loading}
                regular={layers.regularCount}
                view={layers.view}
                onToggleRegular={layers.toggleRegular}
                onToggleLayer={layers.toggleLayer}
                onSetAll={(on) => (on ? layers.showAll() : layers.hideAll())}
                showBrand={false}
              />
            </div>
          </div>
        </BottomSheet>
      </InAppFrame>
    </>
  );
}
