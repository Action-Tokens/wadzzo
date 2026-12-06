import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { api, SERVER_URL } from "~/lib/api/client";
import { persistStorage } from "~/lib/storage";
import { mapStyleFor, useMapMode, useResolvedTheme, type MapMode } from "~/theme/theme";

/**
 * The map the fan looks at, as on the web (wadzzoAR `lib/ar/active-map.ts`, docs/map-editor
 * §7.2): "default" (the app's own map) or a published custom map. Saved on the device. Until
 * the fan picks one, the platform's live map opens (when there is one); a saved map that's gone
 * or unpublished falls back the same way. An older server without `/maps` = Default only.
 */

export const DEFAULT_MAP = "default";

/** One map from `GET /maps` (docs/02-api.md). */
export type ViewerMap = {
  id: string;
  name: string;
  owner: { kind: "platform" | "brand"; name: string | null; logo: string | null };
  isLive: boolean;
  publishedVersion: number;
  /** Whether it has a 3D view; maps without one stay flat. */
  has3d: boolean;
  thumbnailUrl: string | null;
};

type MapsAnswer = { maps: ViewerMap[]; defaultId: string | null };

/** Reading the saved choice failed (storage error, bad value): carry on as never picked. */
let hydrationFailed = false;
const hydrationListeners = new Set<() => void>();

export const useActiveMapStore = create<{ id: string | null; set: (id: string) => void }>()(
  persist((set) => ({ id: null, set: (id) => set({ id }) }), {
    name: "wadzzo-active-map",
    storage: persistStorage,
    // zustand never marks a failed read as hydrated, so note it ourselves (else pins wait forever).
    onRehydrateStorage: () => (_state, error) => {
      if (!error) return;
      hydrationFailed = true;
      hydrationListeners.forEach((l) => l());
    },
  }),
);

export const setActiveMap = (id: string) => useActiveMapStore.getState().set(id);

/** Which map to show for a saved choice (null = never picked); null = Default. */
export function resolveViewerMap(saved: string | null, data: MapsAnswer | undefined): ViewerMap | null {
  if (!data || saved === DEFAULT_MAP) return null;
  return data.maps.find((m) => m.id === saved) ?? data.maps.find((m) => m.id === data.defaultId) ?? null;
}

/** The style a custom map is drawn with (served next to the mobile API, not under it). */
export const mapStyleUrl = (map: Pick<ViewerMap, "id" | "publishedVersion">, theme: "light" | "dark") =>
  `${SERVER_URL}/api/maps/${encodeURIComponent(map.id)}/style/${theme}?v=${map.publishedVersion}`;

const NO_MAPS: ViewerMap[] = [];

function subscribeHydration(onChange: () => void) {
  hydrationListeners.add(onChange);
  const off = useActiveMapStore.persist.onFinishHydration(onChange);
  return () => {
    hydrationListeners.delete(onChange);
    off();
  };
}
const hydrationDone = () => hydrationFailed || useActiveMapStore.persist.hasHydrated();

/** True once the saved choice has been read from the device (or reading it failed). */
const useHydrated = () => useSyncExternalStore(subscribeHydration, hydrationDone);

/** `/maps` taking longer than this counts as failed: the map shouldn't wait on it for drops. */
const MAPS_TIMEOUT_MS = 4000;

async function fetchMaps(signal: AbortSignal): Promise<MapsAnswer> {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal.addEventListener("abort", abort);
  const timer = setTimeout(abort, MAPS_TIMEOUT_MS);
  try {
    return await api<MapsAnswer>("/maps", { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export type ActiveViewerMap = {
  /** The map's id, or "default". */
  id: string;
  map: ViewerMap | null;
  maps: ViewerMap[];
  /** Still finding out which map is on: the map waits so it doesn't load Default first. */
  loading: boolean;
};

export function useActiveMap(): ActiveViewerMap {
  const saved = useActiveMapStore((s) => s.id);
  const hydrated = useHydrated();
  const q = useQuery({
    queryKey: ["maps"] as const,
    // Failing (older server, offline, slow) is an error, not "no maps": a first load that fails
    // shows Default and tries again on the next mount; a later one keeps the maps it had.
    queryFn: ({ signal }) => fetchMaps(signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const map = resolveViewerMap(saved, q.data);
  return {
    id: map?.id ?? DEFAULT_MAP,
    map,
    maps: q.data?.maps ?? NO_MAPS,
    loading: !hydrated || q.isLoading,
  };
}

/**
 * How the map is drawn: the picked custom map's style, else the app's own 2D/3D style. A map
 * without a 3D view is always flat (the fan's 2D/3D choice is kept for other maps).
 */
export function useShownMap(): {
  active: ActiveViewerMap;
  styleURL: string;
  /** The app's own style, for when a custom style can't be loaded. */
  fallbackStyleURL: string;
  mode: MapMode;
  is3d: boolean;
  supports3d: boolean;
} {
  const active = useActiveMap();
  const theme = useResolvedTheme();
  const { mode: chosen } = useMapMode();
  const supports3d = active.map ? active.map.has3d : true;
  const mode: MapMode = supports3d ? chosen : "2d";
  return {
    active,
    styleURL: active.map ? mapStyleUrl(active.map, theme) : mapStyleFor(mode, theme),
    fallbackStyleURL: mapStyleFor(mode, theme),
    mode,
    is3d: mode === "3d",
    supports3d,
  };
}
