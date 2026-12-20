import { useCallback, useMemo, useState } from "react";

import type { DesignRef } from "@wadzzo/map-style";
import type { ArMapLayer, ArPin } from "@wadzzo/ar-core/ar/types";

import { api } from "~/utils/api";

import { fanLayerDesigns } from "./layer-designs";
import type { LayerView } from "./layers";

/**
 * A brand page's layers (docs/layers, brand pages), in the Layers sheet of its map. As on the fan
 * map, the page opens on the brand's regular drops (no layer) with every layer off; turning a
 * layer on shows its drops on the page's map and in its drops list, and its map design (the
 * last designed layer turned on sets the look, else the brand's base look). Kept per visit:
 * opening the page again starts on regular drops.
 */

/** One of the brand's layers, as its switch shows it. */
export type BrandLayerChip = {
  id: string;
  name: string;
  icon: string;
  color: string;
  /** The brand's live drops in it. */
  count: number;
  design: DesignRef | null;
};

/**
 * The brand's layers that have live drops (from the drops themselves), in the server's order
 * (by name) where it lists them, with their map designs; and how many drops have no layer.
 */
export function brandLayerChips(
  pins: readonly Pick<ArPin, "layer">[],
  listed: readonly Pick<ArMapLayer, "id" | "design">[],
): { chips: BrandLayerChip[]; regularCount: number } {
  const byId = new Map<string, BrandLayerChip>();
  let regularCount = 0;
  for (const p of pins) {
    if (!p.layer) {
      regularCount++;
      continue;
    }
    const chip = byId.get(p.layer.id);
    if (chip) chip.count++;
    else byId.set(p.layer.id, { ...p.layer, count: 1, design: null });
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

/** How the page opens: regular drops, every layer off (as the fan map). */
export const BRAND_DEFAULT_VIEW: LayerView = { regular: true, layers: [] };

/** Everything on: regular drops, and every layer (in list order). */
export const allOn = (chips: readonly BrandLayerChip[]): LayerView => ({
  regular: true,
  layers: chips.map((c) => c.id),
});

/**
 * What to ask the server's drops list for: nothing while everything is on (so it's the same
 * request, and cache, as without switches), else the drops with no layer and the layers on.
 */
export function brandLayerShow(
  view: LayerView,
  chips: readonly BrandLayerChip[],
  hasRegular: boolean,
): { regular: boolean; ids: string[] } | undefined {
  const everyLayer = chips.every((c) => view.layers.includes(c.id));
  if (everyLayer && (view.regular || !hasRegular)) return undefined;
  return {
    regular: view.regular,
    ids: chips.filter((c) => view.layers.includes(c.id)).map((c) => c.id),
  };
}

/** Turn one layer on (it goes last, so its design becomes the look) or off. */
export function toggleInView(view: LayerView, id: string): LayerView {
  return view.layers.includes(id)
    ? { ...view, layers: view.layers.filter((l) => l !== id) }
    : { ...view, layers: [...view.layers, id] };
}

const NO_PINS: ArPin[] = [];
const NO_LAYERS: ArMapLayer[] = [];

/** A brand page's map and switches: the brand's drops, its layers, what's on, and the look. */
export function useBrandLayers(brandId: string | null) {
  const pinsQuery = api.pins.list.useQuery(
    { brandId: brandId ?? "" },
    { enabled: Boolean(brandId), refetchOnWindowFocus: false, staleTime: 30_000 },
  );
  const layersQuery = api.pins.layers.useQuery(
    { brandId: brandId ?? "" },
    { enabled: Boolean(brandId), refetchOnWindowFocus: false, staleTime: 5 * 60_000 },
  );
  const base = api.maps.base.useQuery(
    { creatorId: brandId ?? undefined },
    { enabled: Boolean(brandId), refetchOnWindowFocus: false, staleTime: 5 * 60_000 },
  );

  // An older server ignores `brandId`: keep only this brand's drops here too.
  const all = useMemo(
    () => (pinsQuery.data ?? NO_PINS).filter((p) => p.brandId === brandId),
    [pinsQuery.data, brandId],
  );
  const { chips, regularCount } = useMemo(
    () => brandLayerChips(all, layersQuery.data ?? NO_LAYERS),
    [all, layersQuery.data],
  );

  // Null until a layer is switched: regular drops only.
  const [touched, setTouched] = useState<{ brandId: string | null; view: LayerView } | null>(null);
  const view = (touched?.brandId === brandId ? touched?.view : undefined) ?? BRAND_DEFAULT_VIEW;

  const toggleLayer = useCallback(
    (id: string) => setTouched({ brandId, view: toggleInView(view, id) }),
    [brandId, view],
  );
  const toggleRegular = useCallback(
    () => setTouched({ brandId, view: { ...view, regular: !view.regular } }),
    [brandId, view],
  );
  const showAll = useCallback(() => setTouched({ brandId, view: allOn(chips) }), [brandId, chips]);
  const hideAll = useCallback(
    () => setTouched({ brandId, view: { regular: false, layers: [] } }),
    [brandId],
  );

  const pins = useMemo(
    () => all.filter((p) => (p.layer ? view.layers.includes(p.layer.id) : view.regular)),
    [all, view],
  );
  const show = brandLayerShow(view, chips, regularCount > 0);
  const designs = useMemo(() => fanLayerDesigns(view, chips, base.data), [view, chips, base.data]);

  return {
    /** The brand's drops that are on. */
    pins,
    /** All the brand's live drops, on or not. */
    total: all.length,
    chips,
    regularCount,
    view,
    /** For the drops list: undefined while everything is on. */
    show,
    look: designs.look,
    overlays: designs.overlays,
    loading: pinsQuery.isPending || base.isPending,
    toggleLayer,
    toggleRegular,
    showAll,
    hideAll,
  };
}
