import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { api } from "~/lib/api/client";
import { useUid } from "~/lib/api/queries";
import { mapStyleFor, useResolvedTheme } from "~/theme/theme";

import { inBrandView, useBrandLayers, type BrandLayers } from "./brandLayers";
import { mapStyleUrl, pickLayerDesigns, useBaseLook, useOverlayDrawings, type DesignRef, type Drawings } from "./layerDesigns";
import type { ArPin, Coords } from "./types";

/**
 * A brand page's map (and the web's: wadzzoAR `components/brand/BrandDropsMap.tsx`): this brand's
 * live drops in the layers turned on in its Layers sheet (lib/ar/brandLayers; regular drops at
 * first), on the look those layers give (docs/layers, layer designs): the last designed layer on,
 * else the brand's base look, else the platform's, else the app's own map. The other designed
 * layers on add their drawings.
 */

const NO_PINS: ArPin[] = [];

export type BrandMap = {
  /** The drops shown: those in the layers on. */
  pins: ArPin[];
  /** Every live drop of the brand, shown or not. */
  total: number;
  layers: BrandLayers;
  /** The other designed layers' drawings, over the look. */
  overlays: Drawings[];
  /** First load (the brand, its base look or its drops): the skeleton. */
  loading: boolean;
  /** The drops not in yet: the map stays, without "No drops". */
  pinsLoading: boolean;
  styleURL: string;
};

export function useBrandMap(brandId: string | null): BrandMap {
  const theme = useResolvedTheme();
  // Lock / collected states are the viewer's: keyed by them, and under "brandPins" so Follow and
  // a capture (which refresh "brandPins") refresh these too.
  const uid = useUid();
  const { base, loading: baseLoading } = useBaseLook(brandId);
  const q = useQuery({
    queryKey: ["brandPins", "map", brandId, uid] as const,
    queryFn: ({ signal }) => api<ArPin[]>("/pins", { signal, query: { brandId } }),
    enabled: Boolean(brandId),
    staleTime: 30_000,
  });
  const data = q.data;
  const all = useMemo(() => ownPins(data, brandId), [data, brandId]);
  const layers = useBrandLayers(brandId, all);
  const pins = useMemo(() => all.filter((p) => inBrandView(p, layers.view)), [all, layers.view]);
  const designs = useMemo(() => {
    const byLayer = new Map<string, DesignRef>();
    for (const l of layers.chips) if (l.design) byLayer.set(l.id, l.design);
    return pickLayerDesigns(layers.view.layers, byLayer, base);
  }, [layers.chips, layers.view.layers, base]);
  const overlays = useOverlayDrawings(designs.overlays, theme);
  // Brand not in yet (query off) counts as loading too, so "No drops" never flashes.
  const pinsLoading = data === undefined && !q.isError;
  const loading = !brandId || baseLoading || pinsLoading;
  const styleURL = designs.look ? mapStyleUrl(designs.look, theme) : mapStyleFor("2d", theme);
  const total = all.length;
  // One stable object while nothing changes: the hero is memoised on it, so a re-render of the
  // page (a tab switch) doesn't redraw the map and its markers.
  return useMemo(
    () => ({ pins, total, layers, overlays, loading, pinsLoading, styleURL }),
    [pins, total, layers, overlays, loading, pinsLoading, styleURL],
  );
}

/** An older server ignores `?brandId=`: keep only this brand's drops on the device too. */
function ownPins(list: ArPin[] | undefined, brandId: string | null): ArPin[] {
  return (list ?? NO_PINS).filter((p) => p.brandId === brandId);
}

/** Where a map looks: centre and zoom. */
export type PictureAt = { lng: number; lat: number; zoom: number };

export type MapFit =
  | { kind: "bounds"; ne: [number, number]; sw: [number, number] }
  | { kind: "center"; center: [number, number]; zoom: number };

/** A world view, for a brand with no drops on the picked map. */
export const WORLD_VIEW: Coords = { lat: 20, lng: 0 };

/** Where to point the camera: around the brand's drops (one: on it; none: `fallback`, zoomed out). */
export function fitFor(pins: Pick<ArPin, "lat" | "lng">[], fallback: Coords = WORLD_VIEW): MapFit {
  if (pins.length === 0) return { kind: "center", center: [fallback.lng, fallback.lat], zoom: 1 };
  if (pins.length === 1) return { kind: "center", center: [pins[0]!.lng, pins[0]!.lat], zoom: 14 };
  let n = -90, s = 90, e = -180, w = 180;
  for (const p of pins) {
    n = Math.max(n, p.lat);
    s = Math.min(s, p.lat);
    e = Math.max(e, p.lng);
    w = Math.min(w, p.lng);
  }
  // Drops all in one spot: a box that small would zoom past the street.
  if (n - s < 0.002 && e - w < 0.002) return { kind: "center", center: [(e + w) / 2, (n + s) / 2], zoom: 15 };
  return { kind: "bounds", ne: [e, n], sw: [w, s] };
}

/** A place for the map cards' pictures: the middle of the drops, zoomed to take them in. */
export function pictureAtFor(pins: Pick<ArPin, "lat" | "lng">[]): PictureAt {
  const fit = fitFor(pins);
  if (fit.kind === "center") return { lng: fit.center[0], lat: fit.center[1], zoom: Math.min(fit.zoom, 13) };
  const span = Math.max(fit.ne[0] - fit.sw[0], (fit.ne[1] - fit.sw[1]) * 1.5);
  const zoom = Math.max(1, Math.min(13, Math.floor(Math.log2(360 / span))));
  return { lng: (fit.ne[0] + fit.sw[0]) / 2, lat: (fit.ne[1] + fit.sw[1]) / 2, zoom };
}
