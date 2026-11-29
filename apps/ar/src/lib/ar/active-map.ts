"use client";

import { useSyncExternalStore } from "react";

import { DEFAULT_MAP } from "@wadzzo/map-style";

import { api, type RouterOutputs } from "~/utils/api";

/**
 * The map the fan looks at (docs/map-editor §7.2): "default" (the app's own map types) or a
 * published custom map. Saved per device. Until the fan picks one, the platform's live map is
 * shown (when there is one); a saved map that's gone or unpublished falls back the same way.
 */

export type ViewerMap = RouterOutputs["maps"]["list"]["maps"][number];

const KEY = "wadzzo-ar-active-map";
const listeners = new Set<() => void>();
let memory: string | null = null;

function read(): string | null {
  if (memory) return memory;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      memory = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setActiveMap(id: string) {
  memory = id;
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  listeners.forEach((l) => l());
}

/** Which map to show for a saved choice (null = never picked). */
export function resolveViewerMap(
  saved: string | null,
  data: { maps: ViewerMap[]; defaultId: string | null } | undefined,
): ViewerMap | null {
  if (!data || saved === DEFAULT_MAP) return null;
  return (
    data.maps.find((m) => m.id === saved) ?? data.maps.find((m) => m.id === data.defaultId) ?? null
  );
}

export type ActiveViewerMap = {
  /** The map's id, or "default". */
  id: string;
  map: ViewerMap | null;
  maps: ViewerMap[];
  /** Still finding out which maps exist: the map waits so it doesn't load Default first. */
  loading: boolean;
};

const NO_MAPS: ViewerMap[] = [];

export function useActiveMap(): ActiveViewerMap {
  const saved = useSyncExternalStore(subscribe, read, () => null);
  const query = api.maps.list.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });
  const map = resolveViewerMap(saved, query.data);
  return {
    id: map?.id ?? DEFAULT_MAP,
    map,
    maps: query.data?.maps ?? NO_MAPS,
    // A failed list shows Default rather than nothing.
    loading: query.isLoading,
  };
}
