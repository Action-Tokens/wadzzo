import type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { layerPropertySpecs } from "./properties";

/**
 * A layer's filter as Studio's Select data tab shows it: conditions on the features' data,
 * all of which (or any of which) must hold. Filters the form can't show stay as code.
 */

export type FilterOp = "==" | "!=" | ">" | ">=" | "<" | "<=" | "in" | "!in" | "has" | "!has";
export type FilterValue = string | number | boolean;

export interface Condition {
  /** A data field, or "$type" for the geometry type (Point, LineString, Polygon). */
  field: string;
  op: FilterOp;
  /** One value (comparisons), several ("in"), or none ("has"). */
  value?: FilterValue | FilterValue[];
}

export interface FilterForm {
  combine: "all" | "any";
  conditions: Condition[];
}

export const FILTER_OPS: { op: FilterOp; label: string }[] = [
  { op: "==", label: "is" },
  { op: "!=", label: "is not" },
  { op: "in", label: "is one of" },
  { op: "!in", label: "is none of" },
  { op: ">", label: "is more than" },
  { op: ">=", label: "is at least" },
  { op: "<", label: "is less than" },
  { op: "<=", label: "is at most" },
  { op: "has", label: "exists" },
  { op: "!has", label: "doesn't exist" },
];

const isArr = (v: unknown): v is unknown[] => Array.isArray(v);
const isScalar = (v: unknown): v is FilterValue =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** ["get", "class"] → "class"; ["geometry-type"] → "$type". */
function fieldOf(v: unknown): string | null {
  if (!isArr(v)) return null;
  if (v.length === 2 && v[0] === "get" && typeof v[1] === "string") return v[1];
  if (v.length === 1 && v[0] === "geometry-type") return "$type";
  return null;
}

const COMPARE = new Set(["==", "!=", ">", ">=", "<", "<="]);

/** One condition, in expression or legacy syntax; null if it's something else. */
function parseCondition(f: unknown): Condition | null {
  if (!isArr(f) || typeof f[0] !== "string") return null;
  const [op, a, ...rest] = f;
  // Expression syntax.
  if (COMPARE.has(op) && f.length === 3) {
    const field = fieldOf(a);
    if (field && isScalar(rest[0])) return { field, op: op as FilterOp, value: rest[0] };
  }
  if (op === "has" && f.length === 2 && typeof a === "string") return { field: a, op: "has" };
  if (op === "!" && f.length === 2) {
    const inner = parseCondition(a);
    if (inner?.op === "has") return { field: inner.field, op: "!has" };
    if (inner?.op === "in") return { ...inner, op: "!in" };
    return null;
  }
  if (op === "match" && f.length === 5) {
    const field = fieldOf(a);
    const [labels, yes, no] = rest;
    const values = isArr(labels) ? labels : [labels];
    if (field && values.every(isScalar) && typeof yes === "boolean" && no === !yes)
      return { field, op: yes ? "in" : "!in", value: values as FilterValue[] };
  }
  // Legacy syntax: ["==", "class", "park"], ["in", "class", "a", "b"], ["has", "name"].
  if (typeof a === "string" && !isArr(a)) {
    if (COMPARE.has(op) && f.length === 3 && isScalar(rest[0]))
      return { field: a, op: op as FilterOp, value: rest[0] };
    if ((op === "in" || op === "!in") && rest.every(isScalar))
      return { field: a, op, value: rest as FilterValue[] };
    if (op === "!has" && f.length === 2) return { field: a, op: "!has" };
  }
  return null;
}

/** The form for a stored filter: null when there's a filter the form can't show (keep it as code). */
export function parseFilter(filter: unknown): FilterForm | null {
  if (filter === undefined || filter === null || filter === true)
    return { combine: "all", conditions: [] };
  if (!isArr(filter)) return null;
  if (filter[0] === "all" || filter[0] === "any") {
    const conditions = filter.slice(1).map(parseCondition);
    if (conditions.some((c) => !c)) return null;
    return { combine: filter[0], conditions: conditions as Condition[] };
  }
  const one = parseCondition(filter);
  return one ? { combine: "all", conditions: [one] } : null;
}

function writeCondition(c: Condition): unknown[] {
  const get = c.field === "$type" ? ["geometry-type"] : ["get", c.field];
  switch (c.op) {
    case "has":
      return ["has", c.field];
    case "!has":
      return ["!", ["has", c.field]];
    case "in":
    case "!in": {
      const values = isArr(c.value) ? c.value : c.value === undefined ? [] : [c.value];
      // match needs at least one label; an empty list matches nothing (or everything).
      if (!values.length) return c.op === "in" ? ["boolean", false] : ["boolean", true];
      return ["match", get, values, c.op === "in", c.op !== "in"];
    }
    default:
      return [c.op, get, isArr(c.value) ? (c.value[0] ?? "") : (c.value ?? "")];
  }
}

/** The filter to store; undefined (no filter) when there are no conditions. */
export function writeFilter(form: FilterForm): unknown {
  if (!form.conditions.length) return undefined;
  const conds = form.conditions.map(writeCondition);
  return conds.length === 1 && form.combine === "all" ? conds[0] : [form.combine, ...conds];
}

/* ------------------------------------------------------------------------------------------ */

type AnyLayer = LayerSpecification & {
  minzoom?: number;
  maxzoom?: number;
  source?: unknown;
  "source-layer"?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

const find = (style: StyleSpecification, id: string) =>
  style.layers.find((l) => l.id === id) as AnyLayer | undefined;

export function setLayerFilter(style: StyleSpecification, id: string, filter: unknown) {
  const l = find(style, id);
  if (!l) return false;
  const target = l as { filter?: unknown };
  if (filter === undefined) delete target.filter;
  else target.filter = filter;
  return true;
}

/** Zoom extent: the layer shows from `min` up to (not including) `max`. */
export function setLayerZoomRange(
  style: StyleSpecification,
  id: string,
  min: number | undefined,
  max: number | undefined,
) {
  const l = find(style, id);
  if (!l) return false;
  if (min === undefined || min <= 0) delete l.minzoom;
  else l.minzoom = min;
  if (max === undefined || max >= 24) delete l.maxzoom;
  else l.maxzoom = max;
  return true;
}

export function setLayerSource(
  style: StyleSpecification,
  id: string,
  source: string,
  sourceLayer: string | undefined,
) {
  const l = find(style, id);
  if (!l) return false;
  l.source = source;
  if (sourceLayer) l["source-layer"] = sourceLayer;
  else delete l["source-layer"];
  return true;
}

/** Changes a layer's type, keeping only the paint and layout properties the new type has. */
export function setLayerType(style: StyleSpecification, id: string, type: string) {
  const l = find(style, id);
  if (!l) return false;
  if (l.type === type) return true;
  const keep = new Set(layerPropertySpecs(type).map((p) => p.name));
  for (const kind of ["paint", "layout"] as const) {
    const group = l[kind];
    if (!group) continue;
    for (const k of Object.keys(group)) if (!keep.has(k) && k !== "visibility") delete group[k];
    if (!Object.keys(group).length) delete l[kind];
  }
  (l as { type: string }).type = type;
  return true;
}
