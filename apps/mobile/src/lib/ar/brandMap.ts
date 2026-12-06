import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "~/lib/api/client";
import { mapStyleFor, useResolvedTheme } from "~/theme/theme";

import { DEFAULT_MAP, mapStyleUrl, type ViewerMap } from "./activeMap";
import type { ArPin, Coords } from "./types";

/**
 * A brand page's map (mobile only; the web brand page is a list): only this brand's live drops,
 * on Default or one of the brand's own published maps. It opens on the brand's live map, else
 * Default. The choice is this page's alone: the main map's saved map isn't touched.
 */

type MapsAnswer = { maps: ViewerMap[]; defaultId: string | null };
const NO_MAPS: ViewerMap[] = [];
const NO_PINS: ArPin[] = [];

export type BrandMap = {
  /** The brand's own published maps (Default isn't in here). */
  maps: ViewerMap[];
  /** The picked map's id, or "default". */
  mapId: string;
  setMapId: (id: string) => void;
  map: ViewerMap | null;
  pins: ArPin[];
  /** Maps or pins still loading. */
  loading: boolean;
  styleURL: string;
};

export function useBrandMap(brandId: string | null, initialMapId?: string): BrandMap {
  const theme = useResolvedTheme();
  const mapsQ = useQuery({
    queryKey: ["brandMaps", brandId] as const,
    // `/maps` and its `?creatorId=` shipped together: a server without them answers 404 (Default only).
    queryFn: ({ signal }) => api<MapsAnswer>("/maps", { signal, query: { creatorId: brandId } }),
    enabled: Boolean(brandId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  // The brand's own maps; the platform's maps also in the answer aren't the brand's.
  const maps = (mapsQ.data?.maps ?? NO_MAPS).filter((m) => m.owner.kind === "brand");
  // The brand's live map opens first; the platform's live map doesn't count here.
  const opening = mapsQ.data?.defaultId && maps.some((m) => m.id === mapsQ.data!.defaultId) ? mapsQ.data.defaultId : DEFAULT_MAP;
  const [picked, setMapId] = useState<string | null>(initialMapId ?? null);
  const mapId = picked && (picked === DEFAULT_MAP || maps.some((m) => m.id === picked)) ? picked : opening;
  const map = maps.find((m) => m.id === mapId) ?? null;
  const mapsLoading = mapsQ.isLoading;

  const pinsQ = useQuery({
    queryKey: ["brandMapPins", brandId, mapId] as const,
    queryFn: ({ signal }) => api<ArPin[]>("/pins", { signal, query: { brandId, map: mapId } }),
    enabled: Boolean(brandId) && !mapsLoading,
    staleTime: 30_000,
  });
  // An older server ignores `?brandId=`: keep only this brand's drops on the device too.
  const pins = (pinsQ.data ?? NO_PINS).filter((p) => p.brandId === brandId);

  return {
    maps,
    mapId,
    setMapId,
    map,
    pins,
    loading: mapsLoading || pinsQ.isLoading,
    styleURL: map ? mapStyleUrl(map, theme) : mapStyleFor("2d", theme),
  };
}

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
