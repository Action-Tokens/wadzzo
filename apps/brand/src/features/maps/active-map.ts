"use client";

import { useSyncExternalStore } from "react";

import { DEFAULT_MAP } from "@wadzzo/map-style";

import { api, type RouterOutputs } from "~/utils/api";

/**
 * The map shown on `/pins` (docs/map-editor §7.1): "default" (the portal's own map types) or a
 * published custom map. Saved per device; when the saved map is gone or unpublished it falls back
 * to the brand's live map, then the platform's, then Default.
 */

export type AvailableMap = RouterOutputs["maps"]["custom"]["available"]["mine"][number];

const KEY = "wadzzo-brand-active-map";
const subs = new Set<() => void>();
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
  subs.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      memory = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    subs.delete(listener);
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
  subs.forEach((l) => l());
}

/** The saved choice (null = never picked), without resolving it. */
const useSaved = () => useSyncExternalStore(subscribe, read, () => null);

/** Which map to show, given the saved choice and the maps the brand can pick from. */
export function resolveActiveMap(
  saved: string | null,
  maps: { mine: AvailableMap[]; platform: AvailableMap[] } | undefined,
): AvailableMap | null {
  if (!maps || saved === DEFAULT_MAP) return null;
  const published = [...maps.mine, ...maps.platform].filter((m) => m.published);
  return (
    published.find((m) => m.id === saved) ??
    maps.mine.find((m) => m.isLive && m.published) ??
    maps.platform.find((m) => m.isLive && m.published) ??
    null
  );
}

export type ActiveMap = {
  /** The map's id, or "default". */
  id: string;
  /** The custom map (null on Default). */
  map: AvailableMap | null;
  maps: { mine: AvailableMap[]; platform: AvailableMap[] };
  /** Still finding out which maps exist (show Default meanwhile). */
  loading: boolean;
};

/** The active map on `/pins` for this brand (or the brand an admin acts for). */
export function useActiveMap(creatorId?: string): ActiveMap {
  const saved = useSaved();
  const available = api.maps.custom.available.useQuery(creatorId ? { creatorId } : undefined, {
    staleTime: 60_000,
  });
  const maps = available.data ?? { mine: [], platform: [] };
  const map = resolveActiveMap(saved, available.data);
  return {
    id: map?.id ?? DEFAULT_MAP,
    map,
    maps,
    loading: available.isLoading,
  };
}
