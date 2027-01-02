import { create } from "zustand";

import { api, type RouterOutputs } from "~/utils/api";

/** The key for the regular map (no layer) in `shown`. */
export const REGULAR = "none";

/**
 * The layer picked on the base map (docs/layers): the one the brand is "in". The map shows its
 * pins, hotspots and hunts, and new ones are made in it. Null = "No layer": the regular map.
 *
 * `shown` are other layers switched on with their eye (REGULAR for the regular map), shown
 * alongside it so the brand can see several at once; what's made still goes in `id`. All off by
 * default. `pickedHidden`: the picked layer's own eye is off (its drops are hidden, No layer's
 * regular pins included); picking a layer shows it again. Not saved: the map always opens on No
 * layer, shown, with nothing else.
 */
type LayerView = { id: string | null; shown: string[]; pickedHidden: boolean };

/** The keys on the map: the picked layer (unless its eye is off) and those shown with their eye. */
const onKeys = (v: LayerView) =>
  new Set([...(v.pickedHidden ? [] : [v.id ?? REGULAR]), ...v.shown]);

/**
 * The on keys in the order they were turned on: those still on keep their place, `turnedOn`
 * goes last (docs/layers, layer designs: the last designed layer on gives the map its look).
 */
function reorder(prev: readonly string[], next: LayerView, turnedOn?: string) {
  const on = onKeys(next);
  const kept = prev.filter((k) => on.has(k) && k !== turnedOn);
  const added = [...on].filter((k) => !kept.includes(k) && k !== turnedOn);
  return [...kept, ...added, ...(turnedOn && on.has(turnedOn) ? [turnedOn] : [])];
}

export const useSelectedLayer = create<
  LayerView & {
    /** The keys on the map, in the order they were turned on (REGULAR = regular pins). */
    order: string[];
    set: (id: string | null) => void;
    toggleShown: (key: string) => void;
    togglePickedHidden: () => void;
    reset: () => void;
  }
>((set) => ({
  id: null,
  shown: [],
  pickedHidden: false,
  order: [REGULAR],
  set: (id) =>
    set((s) => {
      const next = { id, shown: s.shown, pickedHidden: false };
      return { ...next, order: reorder(s.order, next, id ?? REGULAR) };
    }),
  toggleShown: (key) =>
    set((s) => {
      const turningOn = !s.shown.includes(key);
      const shown = turningOn ? [...s.shown, key] : s.shown.filter((k) => k !== key);
      const next = { id: s.id, shown, pickedHidden: s.pickedHidden };
      return { shown, order: reorder(s.order, next, turningOn ? key : undefined) };
    }),
  togglePickedHidden: () =>
    set((s) => {
      const next = { id: s.id, shown: s.shown, pickedHidden: !s.pickedHidden };
      return {
        pickedHidden: next.pickedHidden,
        order: reorder(s.order, next, next.pickedHidden ? undefined : (s.id ?? REGULAR)),
      };
    }),
  reset: () => set({ id: null, shown: [], pickedHidden: false, order: [REGULAR] }),
}));

export type BrandLayer = RouterOutputs["maps"]["layer"]["list"][number];

/** The brand's layers, by name (shared by the switcher, the forms and the hunt builder). */
export function useBrandLayers(creatorId?: string, enabled = true) {
  return api.maps.layer.list.useQuery(creatorId ? { creatorId } : undefined, {
    staleTime: 30_000,
    enabled,
  });
}

/**
 * True when a pin, hotspot or hunt with this `layerId` belongs on the map: it's in the layer
 * the brand is in (`selected`, unless its eye is off: `pickedHidden`), or in one switched on with
 * its eye (`shown`).
 */
export function onSelectedLayer(
  layerId: string | null | undefined,
  selected: string | null,
  shown: readonly string[] = [],
  pickedHidden = false,
) {
  const id = layerId ?? null;
  return id === selected ? !pickedHidden : shown.includes(id ?? REGULAR);
}
