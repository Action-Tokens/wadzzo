import { useMemo } from "react";

import { pickLayerDesigns, type DesignRef } from "@wadzzo/map-style";
import { REGULAR, useBrandLayers, useSelectedLayer } from "~/features/pins/layers/selected-layer";
import { api } from "~/utils/api";

/**
 * The brand map's look (docs/layers, layer designs): the design of the last layer turned on that
 * has one, else the brand's base look; and the drawings of the other designed layers on.
 */
export function useLayerDesigns(
  creatorId?: string,
  /** Off for a map of several brands: no one brand's design. */
  enabled = true,
): {
  look: (DesignRef & { name: string }) | null;
  overlays: DesignRef[];
  /** Still finding out which designs exist (draw nothing yet, so the style isn't swapped). */
  loading: boolean;
} {
  const layers = useBrandLayers(creatorId, enabled);
  const base = api.maps.layer.base.useQuery(creatorId ? { creatorId } : undefined, {
    staleTime: 60_000,
    enabled,
  });
  const order = useSelectedLayer((s) => s.order);
  return useMemo(() => {
    if (!enabled) return { look: null, overlays: [], loading: false };
    const list = layers.data ?? [];
    const designs = new Map(list.flatMap((l) => (l.design ? [[l.id, l.design] as const] : [])));
    const { look, overlays } = pickLayerDesigns({ order, designs, base: base.data });
    const owner = look && list.find((l) => l.design?.id === look.id);
    return {
      look: look ? { ...look, name: owner ? owner.name : "Base look" } : null,
      overlays,
      loading: layers.isLoading || base.isLoading,
    };
  }, [layers.data, layers.isLoading, base.data, base.isLoading, order, enabled]);
}

export { REGULAR };
