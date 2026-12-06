import type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import type { EditScope, SCALABLE_PROPERTIES, StyleEdit } from "@wadzzo/agent-contract";

import { setFontFamily } from "./assets";
import { adjustColor, mapColors, recolorColor, type ColorAdjust } from "./color";
import { classicGroupOf, layerFolderOf } from "./layers";
import { layerPropertySpecs } from "./properties";
import { BASEMAP_GROUP } from "./ai-plan";
import { scaleValue } from "./scale";
import { STANDARD_OPTION_SPECS } from "./standard-options";

/**
 * Whole-map edits for Ask AI (docs/map-editor, Ask AI step 4): one edit that changes many layers,
 * so "make it warmer" or "roads 40% wider" is a few edits instead of a hundred. Pure functions on
 * a style; they change it in place (an immer draft or a copy) and say why when they can't.
 */

type AnyLayer = LayerSpecification & {
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

type BulkEdit = Extract<
  StyleEdit,
  { op: "adjustColors" | "recolor" | "scaleSizes" | "setFontFamily" }
>;

export const isBulkEdit = (e: StyleEdit): e is BulkEdit =>
  e.op === "adjustColors" ||
  e.op === "recolor" ||
  e.op === "scaleSizes" ||
  e.op === "setFontFamily";

const norm = (s: string) => s.trim().toLowerCase();
const hasScope = (s?: EditScope) => (s?.groups?.length ?? 0) + (s?.layers?.length ?? 0) > 0;

/** The names a layer answers to in a scope: its folder ("Roads"), folder / detail, class id. */
function namesOf(layer: LayerSpecification): string[] {
  const f = layerFolderOf(layer);
  return [f.title, f.detail ? `${f.title} / ${f.detail}` : null, classicGroupOf(layer.id)?.id]
    .filter((n): n is string => Boolean(n))
    .map(norm);
}

/** The layers a scope covers (all when it names none), and whether it reaches the basemap's colours. */
export function scopeTargets(style: StyleSpecification, scope?: EditScope) {
  if (!hasScope(scope)) return { layers: style.layers as AnyLayer[], basemap: true };
  const groups = new Set((scope?.groups ?? []).map(norm));
  const ids = new Set(scope?.layers ?? []);
  return {
    layers: (style.layers as AnyLayer[]).filter(
      (l) => ids.has(l.id) || namesOf(l).some((n) => groups.has(n)),
    ),
    basemap: groups.has(norm(BASEMAP_GROUP)),
  };
}

/** How many layers an edit changes (for the review list), 0 for edits that aren't whole-map. */
export function bulkLayerCount(style: StyleSpecification, e: StyleEdit): number {
  return isBulkEdit(e) ? scopeTargets(style, e.scope).layers.length : 0;
}

const describeScope = (scope?: EditScope) =>
  [...(scope?.groups ?? []), ...(scope?.layers ?? [])].join(", ");

const NO_MATCH = (scope?: EditScope) =>
  `No layer matches ${describeScope(scope)}. Use group names or layer ids that appear in the map`;

/** Every colour of the layers in scope (and the basemap's colour options) through `fn`. Count changed. */
function mapScopeColors(
  style: StyleSpecification,
  scope: EditScope | undefined,
  fn: (c: string) => string | null,
) {
  const { layers, basemap } = scopeTargets(style, scope);
  let changed = 0;
  for (const l of layers) {
    if (!l.paint) continue;
    const colorProps = new Set(
      layerPropertySpecs(l.type)
        .filter((p) => p.kind === "paint" && p.type === "color")
        .map((p) => p.name),
    );
    for (const [name, value] of Object.entries(l.paint)) {
      if (!colorProps.has(name)) continue;
      const next = mapColors(value, fn);
      if (JSON.stringify(next) !== JSON.stringify(value)) {
        l.paint[name] = next;
        changed++;
      }
    }
  }
  if (basemap)
    for (const imp of style.imports ?? []) {
      const config = (imp as { config?: Record<string, unknown> }).config;
      if (!config) continue;
      for (const [key, value] of Object.entries(config)) {
        if (STANDARD_OPTION_SPECS[key]?.type !== "color" || typeof value !== "string") continue;
        const next = fn(value);
        if (next && next !== value) {
          config[key] = next;
          changed++;
        }
      }
    }
  return changed;
}

/** What each size property is on, and the value a layer has when it doesn't set one. */
const SIZE_PROPS: Record<
  (typeof SCALABLE_PROPERTIES)[number],
  { type: string; bag: "paint" | "layout"; fallback: number }
> = {
  "line-width": { type: "line", bag: "paint", fallback: 1 },
  "text-size": { type: "symbol", bag: "layout", fallback: 16 },
  "circle-radius": { type: "circle", bag: "paint", fallback: 5 },
  "icon-size": { type: "symbol", bag: "layout", fallback: 1 },
  "text-halo-width": { type: "symbol", bag: "paint", fallback: 0 },
  "circle-stroke-width": { type: "circle", bag: "paint", fallback: 0 },
};

/** Applies a whole-map edit. A reason when it can't be done (nothing in scope, bad value), else null. */
export function applyBulkEdit(style: StyleSpecification, e: BulkEdit): string | null {
  const { layers } = scopeTargets(style, e.scope);
  switch (e.op) {
    case "adjustColors": {
      const adjust: ColorAdjust = {
        hue: e.hue,
        saturation: e.saturation,
        lightness: e.lightness,
        tint: e.tint,
      };
      if (e.hue === undefined && e.saturation === undefined && e.lightness === undefined && !e.tint)
        return "adjustColors needs a hue, saturation, lightness or tint";
      if (e.saturation !== undefined && (e.saturation < 0 || e.saturation > 4))
        return "Saturation is a multiplier between 0 and 4";
      if (e.lightness !== undefined && (e.lightness < 0 || e.lightness > 4))
        return "Lightness is a multiplier between 0 and 4";
      if (e.tint && !adjustColor(e.tint.color, {})) return `${e.tint.color} isn't a colour`;
      if (hasScope(e.scope) && !layers.length && !scopeTargets(style, e.scope).basemap)
        return NO_MATCH(e.scope);
      mapScopeColors(style, e.scope, (c) => adjustColor(c, adjust));
      return null;
    }
    case "recolor": {
      if (!adjustColor(e.from, {})) return `${e.from} isn't a colour`;
      if (!adjustColor(e.to, {})) return `${e.to} isn't a colour`;
      if (hasScope(e.scope) && !layers.length && !scopeTargets(style, e.scope).basemap)
        return NO_MATCH(e.scope);
      mapScopeColors(style, e.scope, (c) => recolorColor(c, e.from, e.to, e.tolerance));
      return null;
    }
    case "scaleSizes": {
      const prop = SIZE_PROPS[e.property];
      if (!prop) return `${e.property} can't be scaled`;
      if (!(e.factor >= 0.1 && e.factor <= 10)) return "The factor must be between 0.1 and 10";
      if (hasScope(e.scope) && !layers.length) return NO_MATCH(e.scope);
      for (const l of layers) {
        if (l.type !== prop.type) continue;
        const bag = (l[prop.bag] ??= {});
        const current = bag[e.property] ?? (prop.fallback ? prop.fallback : undefined);
        if (current === undefined) continue;
        bag[e.property] = scaleValue(current, e.factor);
      }
      return null;
    }
    case "setFontFamily": {
      if (hasScope(e.scope) && !layers.length) return NO_MATCH(e.scope);
      const done = setFontFamily(
        style,
        e.family,
        hasScope(e.scope) ? new Set(layers.map((l) => l.id)) : null,
      );
      return typeof done === "number" ? null : done.reason;
    }
  }
}

/** Short words for the review list and the edit label. */
export function describeBulkEdit(e: BulkEdit): { title: string; change: string } {
  const where = hasScope(e.scope) ? describeScope(e.scope) : "the whole map";
  switch (e.op) {
    case "adjustColors": {
      const parts = [
        e.hue ? `hue ${e.hue > 0 ? "+" : ""}${Math.round(e.hue)}°` : null,
        e.saturation !== undefined ? `saturation ×${e.saturation}` : null,
        e.lightness !== undefined ? `lightness ×${e.lightness}` : null,
        e.tint ? `tint ${e.tint.color} ${Math.round(e.tint.amount * 100)}%` : null,
      ].filter(Boolean);
      return { title: `Colours · ${where}`, change: parts.join(", ") };
    }
    case "recolor":
      return { title: `Recolour · ${where}`, change: `${e.from} → ${e.to}` };
    case "scaleSizes":
      return { title: `${e.property} · ${where}`, change: `×${e.factor}` };
    case "setFontFamily":
      return { title: `Labels · ${where}`, change: e.family };
  }
}
