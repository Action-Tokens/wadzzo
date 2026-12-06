/**
 * Which map a viewer is looking at: a custom map's id, or "default" (today's Wadzzo map, with no
 * custom map; docs/map-editor P3).
 */
export type ActiveMap = string;
export const DEFAULT_MAP = "default";

/**
 * Whether a pin layer shows on the active map (docs/map-editor D6 + P3, docs/layers):
 * - a layer linked to no map shows on every map, Default included;
 * - a linked layer shows only on the maps it's linked to. `layerMapIds` holds custom map ids
 *   and DEFAULT_MAP when the layer is on Default (`PinLayer.onDefault`), so a layer can be on
 *   Default only, or on Default and some custom maps.
 * Regular pins (no layer) aren't asked: they show on every map.
 */
export function layerVisibleOnMap(layerMapIds: readonly string[], activeMap: ActiveMap): boolean {
  if (layerMapIds.length === 0) return true;
  return layerMapIds.includes(activeMap);
}

/** Style endpoint path for a published map (both apps serve it from their own origin). */
export const mapStylePath = (id: string, theme: "light" | "dark", version: number) =>
  `/api/maps/${encodeURIComponent(id)}/style/${theme}?v=${version}`;
