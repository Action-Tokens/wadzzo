import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { api } from "~/lib/api/client";
import { useUid } from "~/lib/api/queries";
import { mapStyleFor, useResolvedTheme } from "~/theme/theme";

import { mapStyleUrl, useBaseLook } from "./layerDesigns";
import type { ArPin, Coords } from "./types";

/**
 * A brand page's map (mobile only; the web brand page is a list): only this brand's live drops,
 * on the brand's base look (docs/layers, layer designs), else the platform's, else the app's own map.
 */

const NO_PINS: ArPin[] = [];

export type BrandMap = {
  pins: ArPin[];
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
  const pins = useMemo(() => ownPins(data, brandId), [data, brandId]);
  // Brand not in yet (query off) counts as loading too, so "No drops" never flashes.
  const pinsLoading = data === undefined && !q.isError;
  const loading = !brandId || baseLoading || pinsLoading;
  const styleURL = base ? mapStyleUrl(base, theme) : mapStyleFor("2d", theme);
  // One stable object while nothing changes: the hero is memoised on it, so a re-render of the
  // page (a tab switch) doesn't redraw the map and its markers.
  return useMemo(() => ({ pins, loading, pinsLoading, styleURL }), [pins, loading, pinsLoading, styleURL]);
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
