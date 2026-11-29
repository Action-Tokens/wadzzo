import { latest } from "@mapbox/mapbox-gl-style-spec";
import type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

/**
 * A layer's style properties as the editor shows them (Studio's Style tab): what each property
 * is, from the style spec, and its value split into the forms the editor offers — one value,
 * values by zoom (stops), values by a data field, or a raw expression (anything else).
 */

export type PropKind = "paint" | "layout";

export interface PropSpec {
  name: string;
  kind: PropKind;
  /** color, number, enum, boolean, string, formatted, resolvedImage, array */
  type: string;
  /** For arrays: the item type and fixed length. */
  item?: string;
  length?: number;
  values?: string[];
  default?: unknown;
  min?: number;
  max?: number;
  units?: string;
  doc: string;
  /** Can change with zoom. */
  zoom: boolean;
  /** Can change with each feature's data. */
  data: boolean;
  /** Smooth between stops (numbers, colours) rather than jumping. */
  interpolated: boolean;
}

interface RawSpec {
  type: string;
  value?: string;
  length?: number;
  values?: Record<string, unknown> | string[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  units?: string;
  doc?: string;
  private?: boolean;
  expression?: { interpolated?: boolean; parameters?: string[] };
  "property-type"?: string;
}

const SPEC = latest as unknown as Record<string, Record<string, RawSpec>>;

const toSpec = (name: string, kind: PropKind, raw: RawSpec): PropSpec => ({
  name,
  kind,
  type: raw.type,
  item: raw.value,
  length: raw.length,
  values: raw.values
    ? Array.isArray(raw.values)
      ? raw.values
      : Object.keys(raw.values)
    : undefined,
  default: raw.default,
  min: raw.minimum,
  max: raw.maximum,
  units: raw.units,
  doc: raw.doc ?? "",
  zoom: raw.expression?.parameters?.includes("zoom") ?? false,
  data: raw["property-type"] === "data-driven",
  interpolated: raw.expression?.interpolated ?? false,
});

/** The paint and layout properties of a layer type (not the spec's private ones, nor visibility). */
export function layerPropertySpecs(type: string): PropSpec[] {
  const out: PropSpec[] = [];
  for (const kind of ["paint", "layout"] as const) {
    const group = SPEC[`${kind}_${type}`] ?? {};
    for (const [name, raw] of Object.entries(group)) {
      if (raw.private || name === "visibility") continue;
      out.push(toSpec(name, kind, raw));
    }
  }
  return out;
}

export function propertySpec(type: string, name: string): PropSpec | undefined {
  return layerPropertySpecs(type).find((p) => p.name === name);
}

const PREFIXES = ["fill-extrusion", "raster-particle", "fill", "line", "circle", "heatmap"];
const PREFIXES_KEEP = new Set(["text", "icon", "symbol"]);

/** "line-gap-width" → "Gap width"; "text-size" → "Text size" (symbols keep text / icon). */
export function propertyLabel(name: string) {
  let rest = name;
  for (const p of [...PREFIXES, "hillshade", "background", "sky", "model", "building", "raster"])
    if (rest.startsWith(`${p}-`)) {
      rest = rest.slice(p.length + 1);
      break;
    }
  const first = name.split("-")[0]!;
  if (PREFIXES_KEEP.has(first)) rest = name;
  const words = rest.split("-");
  return [words[0]!.charAt(0).toUpperCase() + words[0]!.slice(1), ...words.slice(1)].join(" ");
}

/* ------------------------------------------------------------------------------------------ */

export type Rate = { kind: "linear" } | { kind: "exponential"; base: number } | { kind: "step" };
export type Stop = [number, unknown];

export type PropValue =
  /** Not set: the spec's default applies. */
  | { mode: "default" }
  | { mode: "value"; value: unknown }
  /** Changes with zoom. For "step", the first stop's zoom is ignored (it's the value below the second). */
  | { mode: "zoom"; rate: Rate; stops: Stop[] }
  /** One value per category of a data field, and one for the rest. */
  | { mode: "match"; field: string; cases: [string | number, unknown][]; fallback: unknown }
  /** Smoothly across a numeric data field's range. */
  | { mode: "range"; field: string; stops: Stop[] }
  | { mode: "expression"; value: unknown };

const isArr = (v: unknown): v is unknown[] => Array.isArray(v);
const isZoom = (v: unknown) => isArr(v) && v.length === 1 && v[0] === "zoom";
const getField = (v: unknown) =>
  isArr(v) && v.length === 2 && v[0] === "get" && typeof v[1] === "string" ? v[1] : null;

/** A literal value (not an expression): numbers, strings, booleans and plain arrays of them. */
function isLiteral(v: unknown, spec?: PropSpec): boolean {
  if (v === null || typeof v !== "object") return true;
  if (!isArr(v)) return false;
  if (v[0] === "literal") return true;
  // A fixed-size number array, or an array of strings for array-typed properties.
  if (spec?.type === "array") return v.every((x) => typeof x !== "object" || x === null);
  return false;
}

const unwrapLiteral = (v: unknown) => (isArr(v) && v[0] === "literal" ? v[1] : v);

/** A value the form can show: not an expression (["literal", …] and number arrays are fine). */
const isPlain = (x: unknown) =>
  x === null ||
  typeof x !== "object" ||
  (isArr(x) && (x[0] === "literal" || x.every((y) => typeof y === "number")));

/** Input → output pairs; null unless every input is a number and every output a plain value. */
function pairs(list: unknown[]): Stop[] | null {
  if (list.length % 2) return null;
  const out: Stop[] = [];
  for (let i = 0; i < list.length; i += 2) {
    const z = list[i];
    const x = list[i + 1];
    if (typeof z !== "number" || !isPlain(x)) return null;
    out.push([z, unwrapLiteral(x)]);
  }
  return out;
}

function parseRate(v: unknown): Rate | null {
  if (!isArr(v)) return null;
  if (v[0] === "linear") return { kind: "linear" };
  if (v[0] === "exponential" && typeof v[1] === "number")
    return { kind: "exponential", base: v[1] };
  return null;
}

/** Splits a stored property value into the form the editor shows. */
export function parsePropValue(v: unknown, spec?: PropSpec): PropValue {
  if (v === undefined) return { mode: "default" };
  if (isLiteral(v, spec)) return { mode: "value", value: unwrapLiteral(v) };

  // Legacy functions: {stops, base?, type?} by zoom (with "property" they're data: keep as code).
  if (!isArr(v) && typeof v === "object" && v && "stops" in v && !("property" in v)) {
    const f = v as { stops: Stop[]; base?: number; type?: string };
    const rate: Rate =
      f.type === "interval"
        ? { kind: "step" }
        : f.base && f.base !== 1
          ? { kind: "exponential", base: f.base }
          : { kind: "linear" };
    return { mode: "zoom", rate, stops: f.stops.map(([z, x]) => [z, x]) };
  }

  if (isArr(v)) {
    const [op] = v;
    if (op === "interpolate" && v.length >= 5) {
      const rate = parseRate(v[1]);
      const stops = pairs(v.slice(3));
      if (rate && stops) {
        if (isZoom(v[2])) return { mode: "zoom", rate, stops };
        const field = getField(v[2]);
        if (field && rate.kind === "linear") return { mode: "range", field, stops };
      }
    }
    if (op === "step" && isZoom(v[1]) && v.length >= 3) {
      const rest = pairs(v.slice(3));
      if (rest && isPlain(v[2]))
        return { mode: "zoom", rate: { kind: "step" }, stops: [[0, unwrapLiteral(v[2])], ...rest] };
    }
    if (op === "match" && v.length >= 5 && v.length % 2 === 1) {
      const field = getField(v[1]);
      const body = v.slice(2, -1);
      const cases: [string | number, unknown][] = [];
      let ok = Boolean(field);
      for (let i = 0; ok && i < body.length; i += 2) {
        const k = body[i];
        if ((typeof k === "string" || typeof k === "number") && isPlain(body[i + 1]))
          cases.push([k, unwrapLiteral(body[i + 1])]);
        else ok = false;
      }
      if (ok && field && isPlain(v.at(-1)))
        return { mode: "match", field, cases, fallback: unwrapLiteral(v.at(-1)) };
    }
  }
  return { mode: "expression", value: v };
}

/** Arrays inside expressions must be wrapped in ["literal", …]. */
const wrap = (x: unknown) => (isArr(x) ? ["literal", x] : x);

/** The value to store for an editor form; `undefined` removes the property. */
export function writePropValue(pv: PropValue): unknown {
  switch (pv.mode) {
    case "default":
      return undefined;
    case "value":
      return pv.value;
    case "expression":
      return pv.value;
    case "zoom": {
      const stops = [...pv.stops].sort((a, b) => a[0] - b[0]);
      if (pv.rate.kind === "step") {
        const [first, ...rest] = stops;
        return ["step", ["zoom"], wrap(first?.[1]), ...rest.flatMap(([z, x]) => [z, wrap(x)])];
      }
      const interp = pv.rate.kind === "linear" ? ["linear"] : ["exponential", pv.rate.base];
      return ["interpolate", interp, ["zoom"], ...stops.flatMap(([z, x]) => [z, wrap(x)])];
    }
    case "range": {
      const stops = [...pv.stops].sort((a, b) => a[0] - b[0]);
      return [
        "interpolate",
        ["linear"],
        ["get", pv.field],
        ...stops.flatMap(([z, x]) => [z, wrap(x)]),
      ];
    }
    case "match": {
      // match needs unique labels; a duplicate keeps the first one.
      const seen = new Set<string | number>();
      const cases = pv.cases.filter(([k]) => !seen.has(k) && seen.add(k));
      if (!cases.length) return pv.fallback;
      return [
        "match",
        ["get", pv.field],
        ...cases.flatMap(([k, x]) => [k, wrap(x)]),
        wrap(pv.fallback),
      ];
    }
  }
}

/** Stops are needed for zoom and range; two make a useful start. */
export function startingStops(value: unknown, at: [number, number] = [10, 16]): Stop[] {
  return [
    [at[0], value],
    [at[1], value],
  ];
}

/* ------------------------------------------------------------------------------------------ */

type AnyLayer = LayerSpecification & {
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

export function getLayerProperty(layer: LayerSpecification, kind: PropKind, name: string) {
  return (layer as AnyLayer)[kind]?.[name];
}

/** Sets (or with `undefined`, removes) one property of a layer. False if there's no such layer. */
export function setLayerProperty(
  style: StyleSpecification,
  id: string,
  kind: PropKind,
  name: string,
  value: unknown,
): boolean {
  const layer = style.layers.find((l) => l.id === id) as AnyLayer | undefined;
  if (!layer) return false;
  const group = (layer[kind] ??= {});
  if (value === undefined) {
    delete group[name];
    if (!Object.keys(group).length) delete layer[kind];
  } else group[name] = value;
  return true;
}

/**
 * Renames a layer (and every reference to it: nothing else in a style refers to layer ids).
 * False when the id is taken or the layer isn't there.
 */
export function renameLayer(style: StyleSpecification, id: string, next: string): boolean {
  if (id === next) return true;
  if (style.layers.some((l) => l.id === next)) return false;
  const layer = style.layers.find((l) => l.id === id);
  if (!layer) return false;
  layer.id = next;
  return true;
}
