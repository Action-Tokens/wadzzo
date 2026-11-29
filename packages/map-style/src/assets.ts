import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

/**
 * The fonts and images a style uses (Studio's Fonts and Images): which font stacks label
 * layers ask for, and which sprite images icon layers draw, found in plain values and inside
 * expressions alike.
 */

export interface FontUse {
  /** A font stack: the first font that has a glyph wins. */
  stack: string[];
  layers: string[];
}

/** Common Mapbox font stacks (served by mapbox://fonts/mapbox). */
export const MAPBOX_FONTS: string[][] = [
  ["DIN Pro Regular", "Arial Unicode MS Regular"],
  ["DIN Pro Medium", "Arial Unicode MS Regular"],
  ["DIN Pro Bold", "Arial Unicode MS Bold"],
  ["DIN Pro Italic", "Arial Unicode MS Regular"],
  ["Open Sans Regular", "Arial Unicode MS Regular"],
  ["Open Sans Semibold", "Arial Unicode MS Bold"],
  ["Open Sans Bold", "Arial Unicode MS Bold"],
  ["Open Sans Italic", "Arial Unicode MS Regular"],
  ["Roboto Regular", "Arial Unicode MS Regular"],
  ["Roboto Medium", "Arial Unicode MS Regular"],
  ["Roboto Bold", "Arial Unicode MS Bold"],
  ["Source Sans Pro Regular", "Arial Unicode MS Regular"],
  ["Source Sans Pro Bold", "Arial Unicode MS Bold"],
  ["Noto Sans Regular", "Arial Unicode MS Regular"],
  ["Noto Sans Bold", "Arial Unicode MS Bold"],
  ["Lato Regular", "Arial Unicode MS Regular"],
  ["Lato Bold", "Arial Unicode MS Bold"],
  ["Montserrat Regular", "Arial Unicode MS Regular"],
  ["Montserrat Bold", "Arial Unicode MS Bold"],
  ["Arial Unicode MS Regular"],
  ["Arial Unicode MS Bold"],
];

const isStack = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string");

const key = (stack: string[]) => stack.join(", ");

/** Every font stack inside a text-font value: a plain array, ["literal", […]], or in an expression. */
function stacksIn(v: unknown, out: string[][]) {
  if (!Array.isArray(v)) return;
  if (isStack(v) && !EXPRESSION_OPS.has(v[0]!)) {
    out.push(v);
    return;
  }
  if (v[0] === "literal" && isStack(v[1])) {
    out.push(v[1]);
    return;
  }
  for (const x of v) stacksIn(x, out);
}

/** Expression operators that are arrays of strings (["get", "x"]): not font stacks. */
const EXPRESSION_OPS = new Set(["get", "has", "literal", "zoom", "geometry-type", "id", "config"]);

type AnyLayer = { id: string; type: string; layout?: Record<string, unknown> };

export function fontsInStyle(style: StyleSpecification): FontUse[] {
  const uses = new Map<string, FontUse>();
  for (const l of style.layers as unknown as AnyLayer[]) {
    if (l.type !== "symbol") continue;
    const found: string[][] = [];
    stacksIn(l.layout?.["text-font"], found);
    // No text-font on a label layer: mapbox-gl's default.
    if (!found.length && l.layout?.["text-field"] !== undefined)
      found.push(["Open Sans Regular", "Arial Unicode MS Regular"]);
    for (const stack of found) {
      const u = uses.get(key(stack)) ?? { stack, layers: [] };
      if (!u.layers.includes(l.id)) u.layers.push(l.id);
      uses.set(key(stack), u);
    }
  }
  return [...uses.values()].sort((a, b) => b.layers.length - a.layers.length);
}

function replaceIn(v: unknown, from: string, to: string[]): unknown {
  if (!Array.isArray(v)) return v;
  if (isStack(v) && !EXPRESSION_OPS.has(v[0]!)) return key(v) === from ? [...to] : v;
  if (v[0] === "literal" && isStack(v[1])) return key(v[1]) === from ? ["literal", [...to]] : v;
  return v.map((x) => replaceIn(x, from, to));
}

/** Swaps one font stack for another in every label layer. Returns how many layers changed. */
export function replaceFont(style: StyleSpecification, from: string[], to: string[]): number {
  let changed = 0;
  const fromKey = key(from);
  for (const l of style.layers as unknown as AnyLayer[]) {
    if (l.type !== "symbol" || !l.layout) continue;
    const before = l.layout["text-font"];
    if (before === undefined) continue;
    const after = replaceIn(before, fromKey, to);
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      l.layout["text-font"] = after;
      changed++;
    }
  }
  return changed;
}

/** Sprite image names icon layers ask for by name (images chosen from data aren't listed). */
export function imagesInStyle(style: StyleSpecification): Map<string, string[]> {
  const uses = new Map<string, string[]>();
  const add = (name: string, id: string) => {
    if (!name || name.includes("{")) return;
    const list = uses.get(name) ?? [];
    if (!list.includes(id)) list.push(id);
    uses.set(name, list);
  };
  /** The values an expression can output (its branches), not its inputs or labels. */
  const outputs = (v: unknown[]): unknown[] => {
    const [op] = v;
    if (op === "match") return [...v.slice(3, -1).filter((_, i) => i % 2 === 0), v.at(-1)];
    if (op === "step") return v.slice(2).filter((_, i) => i % 2 === 0);
    if (op === "case") return [...v.slice(2, -1).filter((_, i) => i % 2 === 0), v.at(-1)];
    if (op === "coalesce") return v.slice(1);
    return [];
  };
  const walk = (v: unknown, id: string) => {
    if (typeof v === "string") return add(v, id);
    if (!Array.isArray(v)) return;
    if (v[0] === "image" && typeof v[1] === "string") return add(v[1], id);
    for (const x of outputs(v)) walk(x, id);
  };
  for (const l of style.layers as unknown as (AnyLayer & { paint?: Record<string, unknown> })[]) {
    walk(l.layout?.["icon-image"], l.id);
    for (const k of [
      "fill-pattern",
      "line-pattern",
      "fill-extrusion-pattern",
      "background-pattern",
    ])
      walk(l.paint?.[k], l.id);
  }
  return uses;
}
