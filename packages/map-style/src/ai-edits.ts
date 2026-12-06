import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import type { StyleEdit } from "@wadzzo/agent-contract";

import { fontsInStyle, replaceFont } from "./assets";
import { applyBulkEdit, describeBulkEdit } from "./bulk-edits";
import { setLayerFilter, setLayerZoomRange } from "./filters";
import { layerFolderOf, setLayerVisible } from "./layers";
import { layerPropertySpecs, propertyLabel, setLayerProperty } from "./properties";
import { describeConfigSpec, STANDARD_OPTION_SPECS, toConfigValue } from "./standard-options";
import { validateStyle } from "./validate";

export type { StyleEdit };

/**
 * The editor's AI helper (docs/map-editor, step 9): what the model is told about a map, and how
 * its proposed edits are checked and applied. The worker checks every edit before the person
 * sees it; the editor applies the ones they keep, through the same functions.
 */

/* ---------------------------------------------- whole-map settings ---------------------------- */

/** Mapbox's elevation tiles, added as a source when 3D terrain is turned on. */
export const DEM_SOURCE_ID = "mapbox-dem";
const DEM_SOURCE = {
  type: "raster-dem",
  url: "mapbox://mapbox.mapbox-terrain-dem-v1",
  tileSize: 512,
  maxzoom: 14,
} as const;

type Root = Record<string, unknown>;

/** Turns 3D terrain on (adding the elevation source if needed) or off (removing it if unused). */
export function setTerrain(style: StyleSpecification, on: boolean, exaggeration = 1) {
  const root = style as unknown as Root;
  if (on) {
    style.sources[DEM_SOURCE_ID] ??= { ...DEM_SOURCE };
    root.terrain = { source: DEM_SOURCE_ID, exaggeration };
    return;
  }
  delete root.terrain;
  const used = style.layers.some((l) => "source" in l && l.source === DEM_SOURCE_ID);
  if (!used) delete style.sources[DEM_SOURCE_ID];
}

/* ---------------------------------------------- what the model sees --------------------------- */

/**
 * A value for the model: as it is up to `max` characters, else a description of the expression.
 * Never a cut-off copy: the model would copy the broken JSON back.
 */
function brief(v: unknown, max = 600): unknown {
  if (v === null || typeof v !== "object") return v;
  const json = JSON.stringify(v);
  if (json.length <= max) return v;
  const op = Array.isArray(v) && typeof v[0] === "string" ? v[0] : "object";
  const byZoom = json.includes('["zoom"]') ? " by zoom" : "";
  return `(long ${op} expression${byZoom}, not shown: write a complete new value to change it)`;
}

const LAYOUT_KEYS = new Set(["visibility", "text-field", "text-font", "icon-image", "line-cap"]);

/**
 * A compact description of one style for the model: its basemap options (Standard), whole-map
 * settings and each layer's id, type, group, data and the properties it sets. Drawn content
 * (`wz-draw-*`) is left out: it's edited with the drawing tools.
 */
export function styleContextForAi(style: StyleSpecification, maxLayers = 220) {
  const root = style as unknown as Root;
  const layers = style.layers
    .filter((l) => !l.id.startsWith("wz-draw-"))
    .slice(0, maxLayers)
    .map((l) => {
      const any = l as unknown as {
        "source-layer"?: string;
        filter?: unknown;
        minzoom?: number;
        maxzoom?: number;
        slot?: string;
        paint?: Record<string, unknown>;
        layout?: Record<string, unknown>;
      };
      const folder = layerFolderOf(l);
      const paint = Object.fromEntries(
        Object.entries(any.paint ?? {}).map(([k, v]) => [k, brief(v)]),
      );
      const layout = Object.fromEntries(
        Object.entries(any.layout ?? {})
          .filter(([k]) => LAYOUT_KEYS.has(k))
          .map(([k, v]) => [k, brief(v, 300)]),
      );
      return {
        id: l.id,
        type: l.type,
        group: folder.detail ? `${folder.title} / ${folder.detail}` : folder.title,
        ...(any["source-layer"] ? { sourceLayer: any["source-layer"] } : {}),
        ...(any.slot ? { slot: any.slot } : {}),
        ...(any.minzoom !== undefined ? { minzoom: any.minzoom } : {}),
        ...(any.maxzoom !== undefined ? { maxzoom: any.maxzoom } : {}),
        ...(any.filter !== undefined ? { filter: brief(any.filter, 300) } : {}),
        ...(Object.keys(paint).length ? { paint } : {}),
        ...(Object.keys(layout).length ? { layout } : {}),
      };
    });
  return {
    kind: style.imports?.length ? ("standard" as const) : ("classic" as const),
    imports: (style.imports ?? []).map((i) => ({
      id: i.id,
      url: i.url,
      config: (i as { config?: Record<string, unknown> }).config ?? {},
    })),
    configOptions: style.imports?.length
      ? Object.fromEntries(
          Object.entries(STANDARD_OPTION_SPECS).map(([k, spec]) => [k, describeConfigSpec(spec)]),
        )
      : {},
    root: Object.fromEntries(
      (["projection", "fog", "lights", "terrain", "snow", "rain"] as const)
        .filter((k) => root[k] !== undefined)
        .map((k) => [k, brief(root[k], 300)]),
    ),
    fonts: fontsInStyle(style).map((f) => f.stack),
    // Names whole-map edits (adjustColors…) can use as their scope.
    groups: [...new Set(layers.map((l) => l.group.split(" / ")[0]!))],
    layers,
    layersLeftOut: Math.max(0, style.layers.length - layers.length),
  };
}

/* ---------------------------------------------- labels ---------------------------------------- */

const show = (v: unknown) => {
  if (v === null || v === undefined) return "default";
  if (typeof v === "string") return v;
  const json = JSON.stringify(v);
  return json.length > 40 ? "an expression" : json;
};

const ROOT_NAMES: Record<Extract<StyleEdit, { op: "setRoot" }>["key"], string> = {
  fog: "Atmosphere (fog)",
  lights: "3D lighting",
  terrain: "3D terrain",
  projection: "Projection",
  snow: "Snow",
  rain: "Rain",
};

/** "water · Color → #1e3a8a", in words for the preview list. */
export function editLabel(e: StyleEdit): string {
  switch (e.op) {
    case "setProperty":
      return `${e.layer} · ${propertyLabel(e.name)} → ${show(e.value)}`;
    case "setVisibility":
      return `${e.visible ? "Show" : "Hide"} ${e.layer}`;
    case "setFilter":
      return e.filter === null
        ? `${e.layer} · remove filter`
        : `${e.layer} · filter ${show(e.filter)}`;
    case "setZoomRange":
      return `${e.layer} · zooms ${e.minzoom ?? 0}–${e.maxzoom ?? 24}`;
    case "setConfig":
      return `Basemap · ${e.key} → ${show(e.value)}`;
    case "setRoot": {
      const name = ROOT_NAMES[e.key];
      if (e.value === null) return `Turn off ${name}`;
      if (typeof e.value !== "object") return `${name} → ${show(e.value)}`;
      // Settings are objects ({ color, range… }): say what changes, not the JSON.
      const projection = (e.value as { name?: unknown }).name;
      return e.key === "projection" && typeof projection === "string"
        ? `${name} → ${projection}`
        : `Set ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
    }
    case "replaceFont":
      return `Font ${e.from[0] ?? "?"} → ${e.to[0] ?? "?"}`;
    case "adjustColors":
    case "recolor":
    case "scaleSizes":
    case "setFontFamily": {
      const d = describeBulkEdit(e);
      return `${d.title} → ${d.change}`;
    }
  }
}

/* ---------------------------------------------- applying -------------------------------------- */

const ROOT_KEYS = new Set(["fog", "lights", "terrain", "projection", "snow", "rain"]);

/** Applies one edit; a reason string when it can't (unknown layer, property…), else null. */
export function applyStyleEdit(style: StyleSpecification, e: StyleEdit): string | null {
  const layer = "layer" in e ? (style.layers.find((l) => l.id === e.layer) ?? null) : undefined;
  if (layer === null) return `There's no layer called ${"layer" in e ? e.layer : ""}`;
  switch (e.op) {
    case "setProperty": {
      const spec = layerPropertySpecs(layer!.type).find((p) => p.name === e.name);
      if (!spec) return `${layer!.type} layers don't have ${e.name}`;
      setLayerProperty(style, e.layer, spec.kind, e.name, e.value ?? undefined);
      return null;
    }
    case "setVisibility":
      setLayerVisible(style, e.layer, e.visible);
      return null;
    case "setFilter":
      if (layer!.type === "background") return "Background layers can't be filtered";
      setLayerFilter(style, e.layer, e.filter ?? undefined);
      return null;
    case "setZoomRange":
      setLayerZoomRange(style, e.layer, e.minzoom, e.maxzoom);
      return null;
    case "setConfig": {
      const imp = style.imports?.find((i) => i.id === e.importId);
      if (!imp) return `There's no basemap called ${e.importId}`;
      const target = imp as { config?: Record<string, unknown> };
      if (e.value === null) {
        if (!(e.key in STANDARD_OPTION_SPECS)) return `The basemap has no option ${e.key}`;
        const { [e.key]: _reset, ...rest } = target.config ?? {};
        target.config = rest;
        return null;
      }
      const checked = toConfigValue(e.key, e.value);
      if ("reason" in checked) return checked.reason;
      target.config = { ...target.config, [e.key]: checked.value };
      return null;
    }
    case "setRoot": {
      if (!ROOT_KEYS.has(e.key)) return `${e.key} isn't a map setting`;
      const root = style as unknown as Root;
      if (e.key === "terrain") {
        const ex =
          e.value && typeof e.value === "object" && "exaggeration" in e.value
            ? Number((e.value as { exaggeration: unknown }).exaggeration) || 1
            : 1;
        setTerrain(style, e.value !== null && e.value !== false, ex);
        return null;
      }
      if (e.value === null) delete root[e.key];
      else root[e.key] = JSON.parse(JSON.stringify(e.value));
      return null;
    }
    case "replaceFont":
      return replaceFont(style, e.from, e.to) ? null : `No label uses ${e.from.join(", ")}`;
    case "adjustColors":
    case "recolor":
    case "scaleSizes":
    case "setFontFamily":
      return applyBulkEdit(style, e);
  }
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Checks proposed edits against a style, one by one in order: each must apply and must not add
 * style-spec errors. Returns the ones that pass, and the rest with why.
 */
export function checkStyleEdits(style: StyleSpecification, edits: StyleEdit[]) {
  let current = clone(style);
  const keyOf = (x: { path: string; message: string }) => `${x.path}|${x.message}`;
  let errors = new Set(validateStyle(current).map(keyOf));
  const ok: StyleEdit[] = [];
  /** Edits that leave the style exactly as it was: nothing to show or apply. */
  const unchanged: StyleEdit[] = [];
  const skipped: { edit: StyleEdit; reason: string }[] = [];
  for (const proposed of edits) {
    // The corrected value is what the person sees and applies, not just what was checked.
    let e = proposed;
    if (e.op === "setConfig" && e.value !== null) {
      const checked = toConfigValue(e.key, e.value);
      if ("value" in checked) e = { ...e, value: checked.value };
    }
    const next = clone(current);
    const reason = applyStyleEdit(next, e);
    if (reason) {
      skipped.push({ edit: e, reason });
      continue;
    }
    const after = validateStyle(next);
    // Errors the style already had don't count against an edit; new ones do.
    const added = after.find((x) => !errors.has(keyOf(x)));
    if (!added && JSON.stringify(next) === JSON.stringify(current)) {
      unchanged.push(e);
      continue;
    }
    if (added) {
      skipped.push({ edit: e, reason: added.message });
      continue;
    }
    current = next;
    errors = new Set(after.map(keyOf));
    ok.push(e);
  }
  return { ok, skipped, unchanged, style: current };
}
