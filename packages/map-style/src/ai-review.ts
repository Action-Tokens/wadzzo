import type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import type { StyleEdit } from "@wadzzo/agent-contract";

import { bulkLayerCount, describeBulkEdit, isBulkEdit } from "./bulk-edits";
import { CLASSIC_GROUPS, firstColor } from "./classic-groups";
import { getLayerProperty, propertyLabel } from "./properties";
import { STANDARD_GROUPS, standardLabel } from "./standard-groups";

/**
 * Ask AI's review list: the proposed edits grouped by what they change on the map (Water, Roads,
 * Labels, Basemap colours…), each with its value before and after, so a long list reads as a few
 * decisions. Pure: reads the style the edits are for, changes nothing.
 */

export type ReviewItem = {
  /** The edit's id in the result. */
  id: string;
  /** "water · Color", "Hide poi-label", "Water colour". */
  title: string;
  before: string | null;
  after: string | null;
  /** Swatches when the value is (or starts with) a colour. */
  colorBefore: string | null;
  colorAfter: string | null;
  /** The style layer it changes, when it's one of the map's own (selectable in the editor). */
  layer: string | null;
  /** Extra words under the title, e.g. how many layers a whole-map change reaches. */
  detail: string | null;
};

export type ReviewGroup = { id: string; title: string; items: ReviewItem[] };

/** Short words for a value: numbers and strings as they are, expressions summarised. */
export function reviewValue(v: unknown): string | null {
  if (v === undefined) return null;
  if (v === null) return "default";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v) && typeof v[0] === "string") {
    const op = v[0];
    if (op === "interpolate" || op === "step") return "changes with zoom";
    if (op === "match" || op === "case") return "depends on the feature";
    return "an expression";
  }
  const json = JSON.stringify(v);
  return json.length > 32 ? "a setting" : json;
}

/** Group for a style layer: the editor's classic groups by id, else by what the layer draws. */
function layerGroup(
  layer: LayerSpecification | undefined,
  id: string,
): { id: string; title: string } {
  const g = CLASSIC_GROUPS.find((x) => x.match.test(id) || x.related?.test(id));
  if (g) return { id: g.id, title: g.title };
  if (id.startsWith("wz-")) return { id: "own", title: "Your drawings" };
  if (/road|street|motorway|bridge|tunnel/.test(id) && layer?.type === "line")
    return { id: "roads-other", title: "Other roads" };
  switch (layer?.type) {
    case "symbol":
      return { id: "labels-other", title: "Other labels & icons" };
    case "fill":
    case "fill-extrusion":
      return { id: "areas", title: "Areas & buildings" };
    case "line":
      return { id: "lines", title: "Lines" };
    case "circle":
    case "heatmap":
      return { id: "points", title: "Points" };
    case "background":
      return { id: "land", title: "Land" };
    case "raster":
    case "hillshade":
      return { id: "imagery", title: "Imagery & relief" };
    default:
      return { id: "other", title: "Other layers" };
  }
}

const ROOT_TITLES: Record<string, string> = {
  fog: "Atmosphere (fog)",
  lights: "3D lighting",
  terrain: "3D terrain",
  projection: "Projection",
  snow: "Snow",
  rain: "Rain",
};

const swatch = (v: unknown) => firstColor(v);

function describe(
  style: StyleSpecification,
  id: string,
  e: StyleEdit,
): { group: { id: string; title: string }; item: ReviewItem } {
  const base = {
    id,
    before: null,
    after: null,
    colorBefore: null,
    colorAfter: null,
    layer: null,
    detail: null,
  };
  if (isBulkEdit(e)) {
    const d = describeBulkEdit(e);
    const n = bulkLayerCount(style, e);
    return {
      group: { id: "bulk", title: "Whole-map changes" },
      item: {
        ...base,
        title: d.title,
        after: d.change,
        detail: n ? `${n} layer${n === 1 ? "" : "s"}` : null,
        colorAfter:
          e.op === "recolor" ? e.to : e.op === "adjustColors" ? (e.tint?.color ?? null) : null,
      },
    };
  }
  if ("layer" in e) {
    const layer = style.layers.find((l) => l.id === e.layer);
    const group = layerGroup(layer, e.layer);
    const own = layer ? e.layer : null;
    switch (e.op) {
      case "setProperty": {
        const was = layer ? getLayerProperty(layer, e.kind, e.name) : undefined;
        return {
          group,
          item: {
            ...base,
            layer: own,
            title: `${e.layer} · ${propertyLabel(e.name)}`,
            before: reviewValue(was) ?? "default",
            after: reviewValue(e.value),
            colorBefore: swatch(was),
            colorAfter: swatch(e.value),
          },
        };
      }
      case "setVisibility":
        return {
          group,
          item: { ...base, layer: own, title: `${e.visible ? "Show" : "Hide"} ${e.layer}` },
        };
      case "setFilter":
        return {
          group,
          item: {
            ...base,
            layer: own,
            title:
              e.filter === null ? `${e.layer} · show everything` : `${e.layer} · what it shows`,
          },
        };
      case "setZoomRange":
        return {
          group,
          item: {
            ...base,
            layer: own,
            title: `${e.layer} · zoom range`,
            before: layer ? `${layer.minzoom ?? 0}–${layer.maxzoom ?? 24}` : null,
            after: `${e.minzoom ?? layer?.minzoom ?? 0}–${e.maxzoom ?? layer?.maxzoom ?? 24}`,
          },
        };
    }
  }
  switch (e.op) {
    case "setConfig": {
      const g = STANDARD_GROUPS.find((x) => x.keys.includes(e.key));
      const imp = style.imports?.find((i) => i.id === e.importId) as
        { config?: Record<string, unknown> } | undefined;
      const was = imp?.config?.[e.key];
      return {
        group: { id: `basemap-${g?.id ?? "other"}`, title: `Basemap · ${g?.title ?? "Other"}` },
        item: {
          ...base,
          title: standardLabel(e.key),
          before: reviewValue(was) ?? "default",
          after: reviewValue(e.value),
          colorBefore: swatch(was),
          colorAfter: swatch(e.value),
        },
      };
    }
    case "setRoot": {
      const was = (style as unknown as Record<string, unknown>)[e.key];
      const on = (v: unknown) =>
        v === undefined || v === null || v === false
          ? "off"
          : e.key === "projection"
            ? (reviewValue((v as { name?: unknown }).name) ?? "on")
            : "on";
      return {
        group: { id: "atmosphere", title: "Atmosphere & 3D" },
        item: {
          ...base,
          title: ROOT_TITLES[e.key] ?? e.key,
          before: on(was),
          after: on(e.value),
          colorAfter: swatch((e.value as { color?: unknown } | null)?.color),
        },
      };
    }
    case "replaceFont":
      return {
        group: { id: "fonts", title: "Fonts" },
        item: {
          ...base,
          title: "Label font",
          before: e.from[0] ?? null,
          after: e.to[0] ?? null,
        },
      };
  }
  // Exhaustive above; kept for edits a newer worker may send.
  return { group: { id: "other", title: "Other" }, item: { ...base, title: "Change" } };
}

/** The edits grouped for review, in the order their groups first appear. */
export function groupEditsForReview(
  style: StyleSpecification,
  edits: readonly { id: string; edit: StyleEdit }[],
): ReviewGroup[] {
  const groups = new Map<string, ReviewGroup>();
  for (const { id, edit } of edits) {
    const { group, item } = describe(style, id, edit);
    const g = groups.get(group.id) ?? { ...group, items: [] };
    g.items.push(item);
    groups.set(group.id, g);
  }
  return [...groups.values()];
}
