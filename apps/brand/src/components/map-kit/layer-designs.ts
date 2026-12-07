import {
  drawingsOf,
  lookLayerId,
  mapStylePath,
  type Drawings,
  type StyleSpecification,
} from "@wadzzo/map-style";

/**
 * Layer designs on the brand map (docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md):
 * which design gives the map its look, and which add only their drawings.
 */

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
