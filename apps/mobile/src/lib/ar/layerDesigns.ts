import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { api, SERVER_URL } from "~/lib/api/client";
import { mapStyleFor, useMapMode, useResolvedTheme, type MapMode } from "~/theme/theme";

import { useMapLayer, useMapLayers } from "./layers";

/**
 * Layer designs (docs/layers, as on the web: wadzzoAR `lib/ar/layer-designs.ts`). A brand's layer
 * may have its own map design. The map's look comes from the last designed layer the fan turned
 * on, else the base look (`GET /maps/base`), else the app's own map. Every other designed layer
 * that's on adds its drawings on top. Nothing is saved on the device: the map opens on the base look.
 *
 * An older server (no `design` on layers, no `/maps/base`) means the app's own map, as before.
 */

/** A published design's style: `GET /api/maps/:id/style/:theme?v=<version>`. */
export type DesignRef = { id: string; version: number; has3d: boolean };

/** The style a design is drawn with (served next to the mobile API, not under it). */
export const mapStyleUrl = (d: Pick<DesignRef, "id" | "version">, theme: "light" | "dark") =>
  `${SERVER_URL}/api/maps/${encodeURIComponent(d.id)}/style/${theme}?v=${d.version}`;

/**
 * `order`: the layers on, in the order they were turned on. The look is the last one's design
 * that has one, else `base`; the other designed layers on are overlays. (Same rule as
 * packages/map-style `pickLayerDesigns`; mobile can't import workspace packages.)
 */
export function pickLayerDesigns(
  order: readonly string[],
  designs: ReadonlyMap<string, DesignRef>,
  base: DesignRef | null | undefined,
): { look: DesignRef | null; overlays: DesignRef[] } {
  let lookId: string | null = null;
  for (let i = order.length - 1; i >= 0 && !lookId; i--) if (designs.has(order[i]!)) lookId = order[i]!;
  return {
    look: lookId ? designs.get(lookId)! : (base ?? null),
    overlays: order.filter((k) => k !== lookId && designs.has(k)).map((k) => designs.get(k)!),
  };
}

type StyleJson = { sources?: Record<string, unknown>; layers?: { id: string; source?: unknown }[] };

/** One design's drawn parts, ready to add over another map. */
export type Drawings = { ns: string; sources: Record<string, unknown>; layers: { id: string; source?: unknown }[] };

const isDrawn = (id: string) => id.startsWith("wz-draw-");
const rename = (id: string, ns: string) => `wz-draw-ov-${ns}-${id.slice("wz-draw-".length)}`;

/**
 * The drawn sources and layers (`wz-draw-*`) of a published style, renamed into `ns` so two
 * overlays (or an overlay and the look's own drawings) never share an id. (As map-style `drawingsOf`.)
 */
export function drawingsOf(style: StyleJson, ns: string): Drawings {
  const sources: Record<string, unknown> = {};
  for (const [id, s] of Object.entries(style.sources ?? {})) if (isDrawn(id)) sources[rename(id, ns)] = s;
  const layers = (style.layers ?? [])
    .filter((l) => isDrawn(l.id))
    .map((l) => ({
      ...l,
      id: rename(l.id, ns),
      ...(typeof l.source === "string" && isDrawn(l.source) ? { source: rename(l.source, ns) } : {}),
    }));
  return { ns, sources, layers };
}

/** `/maps/base` taking longer than this counts as failed: the map shouldn't wait on it. */
const BASE_TIMEOUT_MS = 4000;

async function fetchBase(signal: AbortSignal, creatorId?: string): Promise<DesignRef | null> {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal.addEventListener("abort", abort);
  const timer = setTimeout(abort, BASE_TIMEOUT_MS);
  try {
    return await api<DesignRef | null>("/maps/base", { signal: ctrl.signal, query: creatorId ? { creatorId } : undefined });
  } catch {
    // Older server, offline, slow: the app's own map.
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

/** The base look: the platform's, or with `creatorId` that brand's first. */
export function useBaseLook(creatorId?: string | null): { base: DesignRef | null; loading: boolean } {
  const q = useQuery({
    queryKey: ["mapBase", creatorId ?? null] as const,
    queryFn: ({ signal }) => fetchBase(signal, creatorId ?? undefined),
    enabled: creatorId !== null,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return { base: q.data ?? null, loading: q.isLoading };
}

/** The fan map's look and overlays, from the layers turned on (in on order). */
export function useMobileLayerDesigns(): { look: DesignRef | null; overlays: DesignRef[]; loading: boolean } {
  const order = useMapLayer((s) => s.view.layers);
  const { layers } = useMapLayers();
  const { base, loading } = useBaseLook();
  return useMemo(() => {
    const designs = new Map<string, DesignRef>();
    for (const l of layers) if (l.design) designs.set(l.id, l.design);
    return { ...pickLayerDesigns(order, designs, base), loading };
  }, [order, layers, base, loading]);
}

/** Each overlay's drawn parts in `theme`; one that can't be fetched is left out. */
export function useOverlayDrawings(overlays: readonly DesignRef[], theme: "light" | "dark"): Drawings[] {
  const qs = useQueries({
    queries: overlays.map((o) => ({
      queryKey: ["designDrawings", o.id, o.version, theme] as const,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const res = await fetch(mapStyleUrl(o, theme), { signal });
        if (!res.ok) throw new Error(`style ${res.status}`);
        return drawingsOf((await res.json()) as StyleJson, `${o.id}_${theme}_${o.version}`);
      },
      staleTime: Infinity,
      retry: false,
    })),
  });
  const key = qs.map((q) => q.data?.ns ?? "").join("|");
  // Only a new set of loaded overlays changes the answer (not every query re-render).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => qs.flatMap((q) => (q.data ? [q.data] : [])), [key]);
}

/**
 * How the fan map is drawn: the look's style, else the app's own 2D/3D style. A look without a
 * 3D view is always flat (the fan's 2D/3D choice is kept for other looks).
 */
export function useShownMap(): {
  look: DesignRef | null;
  overlays: Drawings[];
  styleURL: string;
  /** The app's own style, for when a design's style can't be loaded. */
  fallbackStyleURL: string;
  mode: MapMode;
  is3d: boolean;
  supports3d: boolean;
} {
  const designs = useMobileLayerDesigns();
  const theme = useResolvedTheme();
  const { mode: chosen } = useMapMode();
  const overlays = useOverlayDrawings(designs.overlays, theme);
  const supports3d = designs.look ? designs.look.has3d : true;
  const mode: MapMode = supports3d ? chosen : "2d";
  return {
    look: designs.look,
    overlays,
    styleURL: designs.look ? mapStyleUrl(designs.look, theme) : mapStyleFor(mode, theme),
    fallbackStyleURL: mapStyleFor(mode, theme),
    mode,
    is3d: mode === "3d",
    supports3d,
  };
}
