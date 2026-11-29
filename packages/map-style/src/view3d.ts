import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

/**
 * Whether a map can be shown in 3D: tilted with raised buildings. Maps that can't are shown flat
 * and their 2D / 3D switch is locked (docs/map-editor §7).
 */

/** Templates built on Mapbox Standard (3D buildings and landmarks) or with Wadzzo's 3D buildings. */
const TEMPLATES_3D: ReadonlySet<string> = new Set(["wadzzo-3d", "standard", "standard-satellite"]);

/** A first answer from the map's template, before its style has loaded. Imported maps: unknown → flat. */
export const templateSupports3d = (template: string) => TEMPLATES_3D.has(template);

const LAYERS_3D: ReadonlySet<string> = new Set(["fill-extrusion", "model", "building"]);

/** The real answer from a style: it imports Standard, or has 3D buildings or models. */
export function styleSupports3d(style: Pick<StyleSpecification, "layers"> & { imports?: unknown }) {
  if (Array.isArray(style.imports) && style.imports.length > 0) return true;
  return (style.layers ?? []).some((l) => LAYERS_3D.has(l.type as string));
}
