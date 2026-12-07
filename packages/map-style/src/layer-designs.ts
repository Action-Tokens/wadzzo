import type {
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
} from "@mapbox/mapbox-gl-style-spec";

import { isDrawStyleLayer } from "./build";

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
