import type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { parseColor } from "./color";
import { scaleValue } from "./scale";

/**
 * Simple mode for classic (non-Standard) styles (docs/map-editor §8.3): friendly groups of layers
 * matched by id. Each group can be shown/hidden and recoloured; roads get a width and labels a
 * size, kept as a multiplier of the template's own value (in layer metadata) so it can be undone.
 */

export type ClassicGroupId =
  | "land"
  | "water"
  | "parks"
  | "buildings"
  | "roads-major"
  | "roads-minor"
  | "paths"
  | "boundaries"
  | "transit"
  | "labels-place"
  | "labels-road"
  | "labels-poi"
  | "labels-water";

export type ClassicGroup = {
  id: ClassicGroupId;
  title: string;
  match: RegExp;
  /** Layers that belong to the group (casings, shadows) and hide with it but keep their colour. */
  related?: RegExp;
  /** "width" scales line-width; "size" scales text-size. */
  scale?: "width" | "size";
};

export const CLASSIC_GROUPS: readonly ClassicGroup[] = [
  { id: "land", title: "Land", match: /^(land|background|landcover)$/ },
  {
    id: "water",
    title: "Water",
    match: /^(water|waterway)$/,
    related: /^(water|waterway)-(shadow|depth)$/,
  },
  { id: "parks", title: "Parks", match: /^(national-park|landuse|park|parks?)$/ },
  {
    id: "buildings",
    title: "Buildings",
    match: /^building(-extrusion|-outline)?$/,
    related: /^building-(underground|entrance|number-label)$/,
  },
  {
    id: "roads-major",
    title: "Major roads",
    match:
      /^(road|bridge|tunnel)-(motorway-trunk|primary|secondary-tertiary|major-link|trunk|motorway)(-2)?$/,
    related:
      /^(road|bridge|tunnel)-(motorway-trunk|primary|secondary-tertiary|major-link|trunk|motorway)(-2)?-case$/,
    scale: "width",
  },
  {
    id: "roads-minor",
    title: "Minor roads",
    match: /^(road|bridge|tunnel)-(street|street-low|minor|minor-link|service-track)$/,
    related: /^(road|bridge|tunnel)-(street|minor|minor-link|service-track)-case$/,
    scale: "width",
  },
  {
    id: "paths",
    title: "Paths",
    match: /^(road|bridge|tunnel)-(path|steps|pedestrian)$/,
    related:
      /^(road|bridge|tunnel)-(path-bg|steps-bg|pedestrian-case|pedestrian-polygon-fill|pedestrian-polygon-pattern)$/,
    scale: "width",
  },
  {
    id: "boundaries",
    title: "Boundaries",
    match: /^admin-\d-boundary(-disputed)?$/,
    related: /^admin-\d-boundary-bg$/,
  },
  {
    id: "transit",
    title: "Rail & ferries",
    match: /^((road|bridge|tunnel)-rail|aerialway|ferry|ferry-auto)$/,
  },
  {
    id: "labels-place",
    title: "Place names",
    match: /^(settlement(-subdivision|-minor|-major)?|state|country|continent)-label$/,
    scale: "size",
  },
  {
    id: "labels-road",
    title: "Road names",
    match: /^(road-label|path-pedestrian-label)$/,
    scale: "size",
  },
  {
    id: "labels-poi",
    title: "Points of interest",
    match: /^(poi-label|airport-label|transit-label)$/,
    scale: "size",
  },
  {
    id: "labels-water",
    title: "Water names",
    match: /^(waterway-label|water-line-label|water-point-label)$/,
    scale: "size",
  },
];

/** The paint property that is "the colour" of a layer of this type. */
export function mainColorProp(type: LayerSpecification["type"]): string | null {
  switch (type) {
    case "background":
      return "background-color";
    case "fill":
      return "fill-color";
    case "line":
      return "line-color";
    case "fill-extrusion":
      return "fill-extrusion-color";
    case "circle":
      return "circle-color";
    case "symbol":
      return "text-color";
    default:
      return null;
  }
}

type AnyLayer = LayerSpecification & {
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};

/** The group's layers; with `related`, also its casings and shadows. */
export function groupLayers(
  style: StyleSpecification,
  group: ClassicGroup,
  related = false,
): AnyLayer[] {
  return (style.layers as AnyLayer[]).filter(
    (l) => group.match.test(l.id) || (related && !!group.related?.test(l.id)),
  );
}

/** Groups that have at least one layer in this style. */
export function classicGroupsFor(style: StyleSpecification): ClassicGroup[] {
  return CLASSIC_GROUPS.filter((g) => groupLayers(style, g).length > 0);
}

export type GroupState = {
  /** true / false, or "mixed" when some layers are hidden. */
  visible: boolean | "mixed";
  /** The first plain colour found (null when every layer uses an expression). */
  color: string | null;
  /** True when layers disagree or use expressions: setting a colour flattens them. */
  colorVaries: boolean;
  /** A colour to show on the swatch: the plain colour, or the first one inside an expression. */
  sample: string | null;
  /** The current multiplier (1 = template). */
  scale: number;
};

const SCALE_KEY = "wz:scale";
const BASE_KEY = "wz:base";

export function readGroup(style: StyleSpecification, group: ClassicGroup): GroupState {
  const layers = groupLayers(style, group);
  const hidden = layers.filter((l) => l.layout?.visibility === "none").length;
  const colors = layers
    .map((l) => {
      const p = mainColorProp(l.type);
      return p ? (l.paint?.[p] ?? (l.type === "symbol" ? "#000000" : undefined)) : undefined;
    })
    .filter((c) => c !== undefined);
  const plain = colors.filter((c): c is string => typeof c === "string");
  const scale =
    layers.map((l) => l.metadata?.[SCALE_KEY]).find((v): v is number => typeof v === "number") ?? 1;
  return {
    visible: hidden === 0 ? true : hidden === layers.length ? false : "mixed",
    color: plain[0] ?? null,
    colorVaries: plain.length !== colors.length || new Set(plain).size > 1,
    sample: plain[0] ?? colors.map(firstColor).find((c) => c !== null) ?? null,
    scale,
  };
}

/** The first string in an expression that parses as a colour. */
export function firstColor(value: unknown): string | null {
  if (typeof value === "string") return parseColor(value) ? value : null;
  if (Array.isArray(value)) {
    for (const v of value) {
      const c = firstColor(v);
      if (c) return c;
    }
  } else if (value && typeof value === "object" && "stops" in value) {
    return firstColor((value as { stops: unknown[] }).stops);
  }
  return null;
}

/** Mutates `style` (an immer draft is fine). */
export function setGroupVisible(style: StyleSpecification, group: ClassicGroup, visible: boolean) {
  for (const l of groupLayers(style, group, true)) {
    l.layout ??= {};
    if (visible) delete l.layout.visibility;
    else l.layout.visibility = "none";
  }
}

export function setGroupColor(style: StyleSpecification, group: ClassicGroup, color: string) {
  for (const l of groupLayers(style, group)) {
    const p = mainColorProp(l.type);
    if (!p) continue;
    l.paint ??= {};
    l.paint[p] = color;
  }
}

const scaledProp = (group: ClassicGroup, type: string) =>
  group.scale === "width" && type === "line"
    ? "line-width"
    : group.scale === "size" && type === "symbol"
      ? "text-size"
      : null;

/** Sets the group's width/size to `k` × the template's value (the original is kept in metadata). */
export function setGroupScale(style: StyleSpecification, group: ClassicGroup, k: number) {
  for (const l of groupLayers(style, group)) {
    const prop = scaledProp(group, l.type);
    if (!prop) continue;
    const bag = prop === "line-width" ? (l.paint ??= {}) : (l.layout ??= {});
    l.metadata ??= {};
    const bases = ((l.metadata[BASE_KEY] as Record<string, unknown> | undefined) ??= {});
    if (!(prop in bases)) bases[prop] = bag[prop] ?? (prop === "line-width" ? 1 : 16);
    if (k === 1) {
      bag[prop] = bases[prop];
      delete l.metadata[SCALE_KEY];
      delete l.metadata[BASE_KEY];
    } else {
      bag[prop] = scaleValue(bases[prop], k);
      l.metadata[SCALE_KEY] = k;
    }
  }
}
