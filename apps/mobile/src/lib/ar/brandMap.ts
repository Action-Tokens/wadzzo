import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { api } from "~/lib/api/client";
import { useUid } from "~/lib/api/queries";
import { mapStyleFor, useResolvedTheme } from "~/theme/theme";

import { DEFAULT_MAP, mapStyleUrl, type ViewerMap } from "./activeMap";
import type { PictureAt } from "./mapPicture";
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
  /** First load (the brand, its maps or the opening map's drops): the skeleton. */
  loading: boolean;
  /** The picked map's drops not in yet (after a switch): the map stays, without "No drops". */
  pinsLoading: boolean;
  /** The maps themselves still loading (the cards' skeleton). */
  mapsLoading: boolean;
  /** Drops per map id ("default" included); undefined while that map's drops load. */
  counts: Record<string, number | undefined>;
  /** Where the map cards' pictures look: around all the brand's drops (null until they're in). */
  pictureAt: PictureAt | null;
  styleURL: string;
};

export function useBrandMap(brandId: string | null, initialMapId?: string): BrandMap {
  const theme = useResolvedTheme();
  // Lock / collected states are the viewer's: keyed by them, and under "brandPins" so Follow and
  // a capture (which refresh "brandPins") refresh these too.
  const uid = useUid();
  const mapsQ = useQuery({
    queryKey: ["brandMaps", brandId] as const,
    // A server without `?creatorId=` would list the fan's maps; it ships before this build does.
    queryFn: ({ signal }) => api<MapsAnswer>("/maps", { signal, query: { creatorId: brandId } }),
    enabled: Boolean(brandId),
    staleTime: 5 * 60_000,
    retry: false,
  });
  // The brand's own maps; the platform's maps also in the answer aren't the brand's.
  const mapsData = mapsQ.data?.maps;
  const maps = useMemo(() => (mapsData ?? NO_MAPS).filter((m) => m.owner.kind === "brand"), [mapsData]);
  // The brand's live map opens first; the platform's live map doesn't count here.
  const opening = mapsQ.data?.defaultId && maps.some((m) => m.id === mapsQ.data!.defaultId) ? mapsQ.data.defaultId : DEFAULT_MAP;
  const [picked, setMapId] = useState<string | null>(initialMapId ?? null);
  const mapId = picked && (picked === DEFAULT_MAP || maps.some((m) => m.id === picked)) ? picked : opening;
  const map = maps.find((m) => m.id === mapId) ?? null;
  const mapsLoading = mapsQ.isLoading;

  // Every map's drops (a brand has a few maps): the cards show each count and switching is instant.
  const ids = [DEFAULT_MAP, ...maps.map((m) => m.id)];
  const pinQs = useQueries({
    queries: ids.map((mapKey) => ({
      queryKey: ["brandPins", "map", brandId, mapKey, uid] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => api<ArPin[]>("/pins", { signal, query: { brandId, map: mapKey } }),
      enabled: Boolean(brandId) && !mapsLoading,
      staleTime: 30_000,
    })),
  });
  const shown = pinQs[ids.indexOf(mapId)];
  const shownData = shown?.data;
  const pins = useMemo(() => ownPins(shownData, brandId), [shownData, brandId]);
  // Counts as a string key, so the object only changes when a count does.
  const countsKey = JSON.stringify(ids.map((mapKey, i) => [mapKey, pinQs[i]?.data ? ownPins(pinQs[i]!.data, brandId).length : null]));
  const counts = useMemo(() => {
    const out: Record<string, number | undefined> = {};
    for (const [mapKey, n] of JSON.parse(countsKey) as [string, number | null][]) out[mapKey] = n ?? undefined;
    return out;
  }, [countsKey]);
  // Once every map has answered (a failed one counts): the brand's drops, for the pictures.
  const allIn = !mapsLoading && pinQs.every((q) => q.data !== undefined || q.isError);
  const everyPin = allIn ? pinQs.flatMap((q) => ownPins(q.data, brandId)) : null;
  const atKey = everyPin ? JSON.stringify(pictureAtFor(everyPin)) : null;
  const pictureAt = useMemo(() => (atKey ? (JSON.parse(atKey) as PictureAt) : null), [atKey]);

  // Brand not in yet (query off) counts as loading too, so "No drops" never flashes. After the
  // first drops are in, switching maps keeps the map up (no skeleton, no rebuild).
  const loading = !brandId || mapsLoading || !pinQs.some((q) => q.data !== undefined || q.isError);
  const pinsLoading = !shown || (shown.data === undefined && !shown.isError);
  const styleURL = map ? mapStyleUrl(map, theme) : mapStyleFor("2d", theme);
  // One stable object while nothing changes: the hero is memoised on it, so a re-render of the
  // page (a tab switch) doesn't redraw the map and its markers.
  return useMemo(
    () => ({ maps, mapId, setMapId, map, pins, loading, pinsLoading, mapsLoading: !brandId || mapsLoading, counts, pictureAt, styleURL }),
    [maps, mapId, map, pins, loading, pinsLoading, brandId, mapsLoading, counts, pictureAt, styleURL],
  );
}

/** An older server ignores `?brandId=`: keep only this brand's drops on the device too. */
function ownPins(list: ArPin[] | undefined, brandId: string | null): ArPin[] {
  return (list ?? NO_PINS).filter((p) => p.brandId === brandId);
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

/** A place for the map cards' pictures: the middle of the drops, zoomed to take them in. */
export function pictureAtFor(pins: Pick<ArPin, "lat" | "lng">[]): PictureAt {
  const fit = fitFor(pins);
  if (fit.kind === "center") return { lng: fit.center[0], lat: fit.center[1], zoom: Math.min(fit.zoom, 13) };
  const span = Math.max(fit.ne[0] - fit.sw[0], (fit.ne[1] - fit.sw[1]) * 1.5);
  const zoom = Math.max(1, Math.min(13, Math.floor(Math.log2(360 / span))));
  return { lng: (fit.ne[0] + fit.sw[0]) / 2, lat: (fit.ne[1] + fit.sw[1]) / 2, zoom };
}
