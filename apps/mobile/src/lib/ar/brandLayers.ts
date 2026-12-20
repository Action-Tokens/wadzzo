import { useMemo } from "react";
import { create } from "zustand";

import type { LayerControl } from "~/components/map/LayerSheet";

import { DEFAULT_LAYER_VIEW, useMapLayers, type LayerView } from "./layers";
import type { ArMapLayer, ArPin } from "./types";

/**
 * A brand page's layers (docs/layers, brand pages; as on the web: wadzzoAR `lib/ar/brand-layers.ts`),
 * in the Layers sheet of its map. As on the fan map, the page opens on the brand's regular drops
 * (no layer) with every layer off; turning a layer on shows its drops on the page's map, its
 * full-screen map and its drops list, and its map design (the last designed layer turned on sets
 * the look, else the brand's base look). Shared by the page and its full-screen map; the page
 * starts over each time it opens.
 *
 * Needs nothing new from the server: the layers come from the brand's own drops (each carries
 * its `layer`), their designs from `GET /layers`. Only the drops list asks for `?show=`, which an
 * older server ignores (it lists every drop).
 */

/** The brand's layers that have live drops, by the server's order (else name), with their designs. */
export function brandLayerChips(
  pins: readonly Pick<ArPin, "layer">[],
  listed: readonly Pick<ArMapLayer, "id" | "design">[],
): { chips: ArMapLayer[]; regularCount: number } {
  const byId = new Map<string, ArMapLayer>();
  let regularCount = 0;
  for (const p of pins) {
    if (!p.layer) {
      regularCount++;
      continue;
    }
    const chip = byId.get(p.layer.id);
    if (chip) chip.pinCount++;
    else byId.set(p.layer.id, { ...p.layer, pinCount: 1, design: null });
  }
  const rank = new Map(listed.map((l, i) => [l.id, i]));
  const designs = new Map(listed.map((l) => [l.id, l.design ?? null]));
  const chips = [...byId.values()]
    .map((c) => ({ ...c, design: designs.get(c.id) ?? null }))
    .sort(
      (a, b) =>
        (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  return { chips, regularCount };
}

/**
 * `?show=` for the brand's drops list: nothing while everything is on (the same request as
 * without layers), else `none` (regular drops) and the layers on, by commas; empty = nothing.
 */
export function brandLayerShow(view: LayerView, chips: readonly Pick<ArMapLayer, "id">[], hasRegular: boolean): string | undefined {
  const everyLayer = chips.every((c) => view.layers.includes(c.id));
  if (everyLayer && (view.regular || !hasRegular)) return undefined;
  const ids = chips.filter((c) => view.layers.includes(c.id)).map((c) => c.id);
  return [...(view.regular ? ["none"] : []), ...ids].join(",");
}

/** Whether a drop shows for `view`. */
export const inBrandView = (pin: Pick<ArPin, "layer">, view: LayerView) =>
  pin.layer ? view.layers.includes(pin.layer.id) : view.regular;

/** Turn one layer on (it goes last, so its design becomes the look) or off. */
export function toggleInView(view: LayerView, id: string): LayerView {
  return view.layers.includes(id) ? { ...view, layers: view.layers.filter((l) => l !== id) } : { ...view, layers: [...view.layers, id] };
}

/** What's on, per brand; not saved on the device. */
export const useBrandLayerViews = create<{
  views: Record<string, LayerView>;
  set: (brandId: string, view: LayerView) => void;
  /** The page opened: back to regular drops. */
  reset: (brandId: string) => void;
}>()((set) => ({
  views: {},
  set: (brandId, view) => set((s) => ({ views: { ...s.views, [brandId]: view } })),
  reset: (brandId) =>
    set((s) => {
      if (!(brandId in s.views)) return s;
      const { [brandId]: _gone, ...rest } = s.views;
      return { views: rest };
    }),
}));

export type BrandLayers = {
  /** The brand's layers, as the Layers sheet lists them. */
  chips: ArMapLayer[];
  regularCount: number;
  view: LayerView;
  /** For the Layers sheet. */
  control: LayerControl;
  /** For the drops list's `?show=`. */
  show: string | undefined;
};

/** The brand's layers and what's on, from all its drops. */
export function useBrandLayers(brandId: string | null, pins: readonly ArPin[]): BrandLayers {
  const { layers: listed } = useMapLayers();
  const stored = useBrandLayerViews((s) => (brandId ? s.views[brandId] : undefined));
  const setView = useBrandLayerViews((s) => s.set);
  const view = stored ?? DEFAULT_LAYER_VIEW;
  const { chips, regularCount } = useMemo(() => brandLayerChips(pins, listed), [pins, listed]);
  return useMemo(() => {
    const put = (v: LayerView) => brandId && setView(brandId, v);
    return {
      chips,
      regularCount,
      view,
      control: {
        view,
        toggleRegular: () => put({ ...view, regular: !view.regular }),
        toggleLayer: (id) => put(toggleInView(view, id)),
        setAll: (on) => put(on ? { regular: true, layers: chips.map((c) => c.id) } : { regular: false, layers: [] }),
        showBrand: false,
      },
      show: chips.length ? brandLayerShow(view, chips, regularCount > 0) : undefined,
    };
  }, [brandId, chips, regularCount, view, setView]);
}
