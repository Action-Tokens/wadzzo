import { pickLayerDesigns, type DesignRef } from "@wadzzo/map-style";
import type { ArMapLayer } from "@wadzzo/ar-core/ar/types";

import { api } from "~/utils/api";

import { useMapLayer, useMapLayers, type LayerView } from "./layers";

/**
 * Which map designs the fan map loads (docs/layers, layer designs): the look of the last
 * designed layer turned on (`view.layers` is in the order they were turned on), else the
 * platform's base look, else none (the app's own map types). The other designed layers on add
 * their drawings. Only listed layers count: one whose chip has gone gives nothing.
 */
export function fanLayerDesigns(
  view: LayerView,
  layers: readonly Pick<ArMapLayer, "id" | "design">[],
  base: DesignRef | null | undefined,
): { look: DesignRef | null; overlays: DesignRef[] } {
  const designs = new Map(
    layers.flatMap((l) => (l.design ? [[l.id, { ...l.design, published: true }] as const] : [])),
  );
  return pickLayerDesigns({
    order: view.layers,
    designs,
    base: base ? { ...base, published: true } : null,
  });
}

/** The fan map's designs; `loading` until the platform's base look is known. */
export function useFanLayerDesigns() {
  const view = useMapLayer((s) => s.view);
  const { layers } = useMapLayers();
  const base = api.maps.base.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });
  return { ...fanLayerDesigns(view, layers, base.data), loading: base.isPending };
}
