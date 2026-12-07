import type {
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
} from "@mapbox/mapbox-gl-style-spec";

import { isDrawStyleLayer } from "./build";
import { mapStylePath } from "./visibility";

/**
 * Layer designs (docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md): a pin layer
 * may have its own map design. The map's base look comes from the last designed layer turned on;
 * the drawings of every other designed layer that's on are added on top at runtime. These helpers
 * are shared by the brand portal, the fan web app and mobile.
 */

/** The layer whose design gives the map its look: the last one in `onOrder` that has a design. */
export function lookLayerId(
  onOrder: readonly string[],
  designed: ReadonlySet<string>,
): string | null {
  for (let i = onOrder.length - 1; i >= 0; i--) if (designed.has(onOrder[i]!)) return onOrder[i]!;
  return null;
}

/**
 * Runtime overlays use their own id prefix, so they never clash with a base style's own drawings
 * (`wz-draw-<draw layer id>`, where ids start with "l") and still count as drawn content
 * (`isDrawStyleLayer`), so tapping them opens notes like any drawing.
 */
const OVERLAY_PREFIX = "wz-draw-ov-";

/** One design's drawn parts, ready to add to another map. */
export type Drawings = {
  /** Names the overlay; change it when the content changes (theme, version) so it's re-added. */
  ns: string;
  sources: Record<string, SourceSpecification>;
  layers: LayerSpecification[];
};

const rename = (id: string, ns: string) => `${OVERLAY_PREFIX}${ns}-${id.slice("wz-draw-".length)}`;

/** The drawn sources and style layers (`wz-draw-*`) of a built style, renamed into `ns`. */
export function drawingsOf(style: StyleSpecification, ns: string): Drawings {
  const sources: Record<string, SourceSpecification> = {};
  for (const [id, source] of Object.entries(style.sources ?? {}))
    if (isDrawStyleLayer(id)) sources[rename(id, ns)] = structuredClone(source);
  const layers = (style.layers ?? [])
    .filter((l) => isDrawStyleLayer(l.id))
    .map((l) => {
      const copy = structuredClone(l) as LayerSpecification & { source?: unknown };
      copy.id = rename(l.id, ns);
      if (typeof copy.source === "string" && isDrawStyleLayer(copy.source))
        copy.source = rename(copy.source, ns);
      return copy as LayerSpecification;
    });
  return { ns, sources, layers };
}

/** The parts of a mapbox map (web or a wrapper) that `syncDrawings` needs. */
export type MapLike = {
  getSource(id: string): unknown;
  addSource(id: string, source: SourceSpecification): void;
  removeSource(id: string): void;
  getLayer(id: string): unknown;
  addLayer(layer: LayerSpecification): void;
  removeLayer(id: string): void;
  getStyle(): { sources?: Record<string, unknown>; layers?: { id: string }[] } | undefined;
};

/**
 * Makes the map's overlay drawings exactly `wanted`: adds what's missing, removes overlays no
 * longer wanted, and leaves everything else alone. Safe to call again (after a style swap, which
 * drops runtime parts, it adds them back).
 */
export function syncDrawings(map: MapLike, wanted: readonly Drawings[]): void {
  const style = map.getStyle();
  const wantedLayers = new Set(wanted.flatMap((d) => d.layers.map((l) => l.id)));
  const wantedSources = new Set(wanted.flatMap((d) => Object.keys(d.sources)));

  for (const { id } of style?.layers ?? [])
    if (id.startsWith(OVERLAY_PREFIX) && !wantedLayers.has(id)) map.removeLayer(id);
  for (const id of Object.keys(style?.sources ?? {}))
    if (id.startsWith(OVERLAY_PREFIX) && !wantedSources.has(id)) map.removeSource(id);

  for (const d of wanted) {
    for (const [id, source] of Object.entries(d.sources))
      if (!map.getSource(id)) map.addSource(id, source);
    for (const layer of d.layers) if (!map.getLayer(layer.id)) map.addLayer(layer);
  }
}

/** A published design's style to load. */
export type DesignRef = { id: string; version: number; has3d: boolean };

type Design = DesignRef & { published: boolean };

/**
 * `order`: the layers on, in the order they were turned on. The look is the design of the last
 * one with a published design, else the base look (if published), else none (today's map). The
 * other designed layers on add their drawings.
 */
export function pickLayerDesigns({
  order,
  designs,
  base,
}: {
  order: readonly string[];
  designs: ReadonlyMap<string, Design>;
  base: Design | null | undefined;
}): { look: DesignRef | null; overlays: DesignRef[] } {
  const published = new Set([...designs].filter(([, d]) => d.published).map(([id]) => id));
  const lookId = lookLayerId(order, published);
  const ref = (d: Design): DesignRef => ({ id: d.id, version: d.version, has3d: d.has3d });
  const look = lookId ? ref(designs.get(lookId)!) : base?.published ? ref(base) : null;
  const overlays = order
    .filter((k) => k !== lookId && published.has(k))
    .map((k) => ref(designs.get(k)!));
  return { look, overlays };
}

/**
 * Each overlay's drawn parts in `theme`, named by design, theme and version (so a theme change
 * or a new publish replaces them). One that can't be fetched is left out; the map carries on.
 */
export async function loadOverlayDrawings(
  overlays: readonly DesignRef[],
  theme: "light" | "dark",
  fetchStyle: (url: string) => Promise<StyleSpecification>,
): Promise<Drawings[]> {
  const loaded = await Promise.all(
    overlays.map(async (o) => {
      try {
        const style = await fetchStyle(mapStylePath(o.id, theme, o.version));
        return drawingsOf(style, `${o.id}_${theme}_${o.version}`);
      } catch {
        return null;
      }
    }),
  );
  return loaded.filter((d): d is Drawings => d !== null);
}
