import type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { isDrawStyleLayer, hasImports } from "./build";
import { CLASSIC_GROUPS } from "./classic-groups";
import { isReservedId } from "./doc";

/**
 * The editor's Layers panel (docs/map-editor §8.4, Mapbox Studio layout): reading a style's own
 * layers in the order they're listed (top first), grouping them, and the add / duplicate /
 * delete / hide / move operations. Every operation mutates the style it's given (the editor
 * runs them inside an immer draft) and is applied to light and dark alike.
 */

type AnyLayer = LayerSpecification & {
  slot?: string;
  layout?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};

/** Standard's slots, top first. A layer without a slot draws above all of them. */
export const SLOTS = ["top", "middle", "bottom"] as const;
export type Slot = (typeof SLOTS)[number];

export const layerSlot = (layer: LayerSpecification): Slot | null => {
  const slot = (layer as AnyLayer).slot;
  return SLOTS.includes(slot as Slot) ? (slot as Slot) : null;
};

/** The layers people edit, top first: drawn content (`wz-draw-*`) is listed with the drawings. */
export function styleLayersTopFirst(style: StyleSpecification): LayerSpecification[] {
  return style.layers.filter((l) => !isDrawStyleLayer(l.id)).reverse();
}

export const isLayerVisible = (layer: LayerSpecification) =>
  (layer as AnyLayer).layout?.visibility !== "none";

/** A layer id not used yet in any of the styles: "roads", "roads-2", "roads-3"… */
export function uniqueLayerId(styles: readonly StyleSpecification[], base: string): string {
  const taken = new Set(styles.flatMap((s) => s.layers.map((l) => l.id)));
  const clean =
    base
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^\w.-]/g, "")
      .replace(/^(wz-draw-|wz-pin)/, "") || "layer";
  if (!taken.has(clean) && !isReservedId(clean)) return clean;
  const stem = clean.replace(/-\d+$/, "");
  for (let n = 2; ; n++) if (!taken.has(`${stem}-${n}`)) return `${stem}-${n}`;
}

const indexOf = (style: StyleSpecification, id: string) =>
  style.layers.findIndex((l) => l.id === id);

/**
 * Adds `layer` to the style: above `aboveId` when given (and present), otherwise at the top of
 * the list (in Standard styles, at the end of its slot's layers, which draws on top).
 */
export function addLayer(style: StyleSpecification, layer: LayerSpecification, aboveId?: string) {
  const at = aboveId ? indexOf(style, aboveId) : -1;
  if (at >= 0) style.layers.splice(at + 1, 0, layer);
  else style.layers.push(layer);
}

/** A copy of layer `id` named `newId`, just above it. False when there's no such layer. */
export function duplicateLayer(style: StyleSpecification, id: string, newId: string): boolean {
  const at = indexOf(style, id);
  if (at < 0) return false;
  // JSON copy: works on immer drafts too (structuredClone can't copy their proxies).
  const copy = JSON.parse(JSON.stringify(style.layers[at])) as AnyLayer;
  copy.id = newId;
  style.layers.splice(at + 1, 0, copy);
  return true;
}

export function removeLayer(style: StyleSpecification, id: string) {
  const at = indexOf(style, id);
  if (at >= 0) style.layers.splice(at, 1);
}

export function setLayerVisible(style: StyleSpecification, id: string, visible: boolean) {
  const layer = style.layers.find((l) => l.id === id) as AnyLayer | undefined;
  if (!layer) return;
  if (visible) {
    if (layer.layout) {
      delete layer.layout.visibility;
      if (!Object.keys(layer.layout).length) delete layer.layout;
    }
  } else (layer.layout ??= {}).visibility = "none";
}

/**
 * Moves layer `id` in the list (top first): just above `aboveId`, or, with null, to the bottom
 * of `slot` (or of the whole list). `slot` (Standard styles) puts it in that slot; undefined
 * keeps its slot. A move onto itself does nothing.
 */
export function moveLayer(
  style: StyleSpecification,
  id: string,
  target: { aboveId: string | null; slot?: Slot | null },
) {
  if (target.aboveId === id) return;
  const at = indexOf(style, id);
  if (at < 0) return;
  const [layer] = style.layers.splice(at, 1) as [AnyLayer];
  if (target.slot !== undefined) {
    if (target.slot) layer.slot = target.slot;
    else delete layer.slot;
  }
  if (target.aboveId) {
    const below = indexOf(style, target.aboveId);
    style.layers.splice(below + 1, 0, layer);
    return;
  }
  // Bottom of the slot: before the first layer of that slot (or the start of the list).
  const first = style.layers.findIndex(
    (l) =>
      !isDrawStyleLayer(l.id) &&
      (target.slot === undefined || layerSlot(l) === (layer.slot ?? null)),
  );
  style.layers.splice(first < 0 ? 0 : first, 0, layer);
}

/* --------------------------------------------------------------------------------------- */
/* Grouping for the list                                                                     */

export type LayerFolder = { key: string; title: string; detail?: string; ids: string[] };

/** The classic group (Water, Major roads, Place names…) a layer belongs to, or null. */
export function classicGroupOf(id: string): { id: string; title: string } | null {
  const g = CLASSIC_GROUPS.find((c) => c.match.test(id) || c.related?.test(id));
  return g ? { id: g.id, title: g.title } : null;
}

/**
 * Which folder a layer goes in: Mapbox's own component label when the style has one
 * (`metadata["mapbox:group"]`, e.g. "Land & water, water", as Studio shows it), else our
 * classic group, else "Other layers".
 */
export function layerFolderOf(layer: LayerSpecification): {
  key: string;
  title: string;
  detail?: string;
} {
  const group = (layer as AnyLayer).metadata?.["mapbox:group"];
  if (typeof group === "string" && group.trim()) {
    const [title, ...rest] = group.split(",");
    return { key: group, title: title!.trim(), detail: rest.join(",").trim() || undefined };
  }
  const classic = classicGroupOf(layer.id);
  return classic
    ? { key: classic.id, title: classic.title }
    : { key: "other", title: "Other layers" };
}

/**
 * A classic style's layers, top first, in folders: each run of neighbouring layers in the same
 * group is one folder, so the folders keep the drawing order.
 */
export function classicFolders(style: StyleSpecification): LayerFolder[] {
  const folders: LayerFolder[] = [];
  for (const layer of styleLayersTopFirst(style)) {
    const f = layerFolderOf(layer);
    const last = folders.at(-1);
    if (last?.key.startsWith(`${f.key}#`)) last.ids.push(layer.id);
    else folders.push({ ...f, key: `${f.key}#${folders.length}`, ids: [layer.id] });
  }
  return folders;
}

/** A Standard-based style's own layers by slot, top first (no slot = above everything). */
export function slotGroups(style: StyleSpecification): Record<Slot | "none", string[]> {
  const out: Record<Slot | "none", string[]> = { none: [], top: [], middle: [], bottom: [] };
  for (const layer of styleLayersTopFirst(style)) out[layerSlot(layer) ?? "none"].push(layer.id);
  return out;
}

export { hasImports };
