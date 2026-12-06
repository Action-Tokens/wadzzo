import { Color } from "@mapbox/mapbox-gl-style-spec";
import type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import type { StyleEdit } from "@wadzzo/agent-contract";

import { adjustColor, mapColors } from "./color";

/**
 * Ask AI's quality checks (step 7): after a set of changes, are the labels still readable (WCAG
 * contrast) and do the parts still look right together (water apart from land, roads apart from
 * land)? Pure, and only about what the changes made worse, so a map that already broke a rule
 * isn't flagged for it. Each problem comes with edits that fix it.
 *
 * Reads the map's own layers (classic styles, and anything drawn on top of a basemap); the labels
 * inside an imported basemap (Mapbox Standard) can't be seen, so they aren't checked.
 */

/** WCAG AA for normal-size text; map labels are small. */
export const LABEL_CONTRAST = 4.5;
/** Colour difference (CIE76 ΔE) under which two areas read as the same colour. */
export const WATER_LAND_DELTA = 10;
export const ROADS_LAND_DELTA = 6;

export type QualityIssue = {
  id: "labels" | "water-land" | "roads-land";
  title: string;
  detail: string;
  /** The layers it's about (the first few are named in the detail). */
  layers: string[];
  /** setProperty edits that put it right, worked out on the map with the changes. */
  fix: StyleEdit[];
};

type Rgb = { r: number; g: number; b: number };
type Rgba = Rgb & { a: number };

/** Straight (not premultiplied) 0–1 channels; null if it isn't a colour. */
function rgba(value: string): Rgba | null {
  const c = Color.parse(value);
  if (!c) return null;
  const k = c.a > 0 ? 1 / c.a : 0;
  const ch = (n: number) => Math.min(1, Math.max(0, n * k));
  return { r: ch(c.r), g: ch(c.g), b: ch(c.b), a: c.a };
}

/** A see-through colour as it shows over an opaque one. */
const over = (top: Rgba, under: Rgb): Rgb => ({
  r: top.r * top.a + under.r * (1 - top.a),
  g: top.g * top.a + under.g * (1 - top.a),
  b: top.b * top.a + under.b * (1 - top.a),
});

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** WCAG relative luminance. */
export function luminance({ r, g, b }: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio, 1–21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** CIE76 colour difference (Lab, D65): about 2 is just noticeable, over 10 is clearly different. */
export function deltaE(a: Rgb, b: Rgb): number {
  const lab = ({ r, g, b: bl }: Rgb) => {
    const [R, G, B] = [linear(r), linear(g), linear(bl)];
    const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116);
    const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
    const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
    const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)] as const;
  };
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/**
 * What a property value can come out as: a plain value, the outputs of interpolate / step / match
 * / case (not their inputs or labels), legacy `{ stops }`, and the arguments of other expressions.
 */
export function valueOutputs(value: unknown): unknown[] {
  if (value && typeof value === "object" && !Array.isArray(value) && "stops" in value)
    return (value as { stops: [unknown, unknown][] }).stops.flatMap(([, v]) => valueOutputs(v));
  if (!Array.isArray(value) || typeof value[0] !== "string") return [value];
  const [op, ...args] = value as [string, ...unknown[]];
  const pick = (keep: (i: number, n: number) => boolean) =>
    args.filter((_, i) => keep(i, args.length)).flatMap(valueOutputs);
  switch (op) {
    case "literal":
      return [];
    case "interpolate":
    case "interpolate-hcl":
    case "interpolate-lab":
      return pick((i) => i >= 3 && i % 2 === 1);
    case "step":
      return pick((i) => i === 1 || (i >= 3 && i % 2 === 1));
    case "match":
      return pick((i, n) => (i >= 2 && i % 2 === 0) || i === n - 1);
    case "case":
      return pick((i, n) => i % 2 === 1 || i === n - 1);
    default:
      return args.flatMap(valueOutputs);
  }
}

const colorsOf = (value: unknown, fallback?: string): Rgba[] => {
  const out = valueOutputs(value ?? fallback)
    .map((v) => (typeof v === "string" ? rgba(v) : null))
    .filter((c): c is Rgba => c !== null);
  return out.length || !fallback ? out : [rgba(fallback)!];
};

const shown = (l: LayerSpecification) => l.layout?.visibility !== "none";
const paintOf = (l: LayerSpecification, name: string): unknown =>
  (l.paint as Record<string, unknown> | undefined)?.[name];

/** The land: the first background layer's colour(s). */
function landColors(style: StyleSpecification): Rgb[] {
  const bg = style.layers.find((l) => l.type === "background" && shown(l));
  if (!bg) return [];
  const white = { r: 1, g: 1, b: 1 };
  return colorsOf(paintOf(bg, "background-color"), "#000000").map((c) => over(c, white));
}

/** Whether the checks can read this map: it has a land (background) layer of its own. */
export function qualityCheckable(style: StyleSpecification): boolean {
  return landColors(style).length > 0;
}

/** The water fill layer ("water", else the first water fill that isn't a shadow). */
function waterLayer(style: StyleSpecification): LayerSpecification | undefined {
  const fills = style.layers.filter((l) => l.type === "fill" && shown(l));
  return fills.find((l) => l.id === "water") ?? fills.find((l) => /water(?!.*shadow)/.test(l.id));
}

function waterColors(style: StyleSpecification, land: Rgb[]): Rgb[] {
  const w = waterLayer(style);
  if (!w || !land[0]) return [];
  return colorsOf(paintOf(w, "fill-color"), "#000000").map((c) => over(c, land[0]!));
}

const WATER_LABEL = /water|marine|ocean/;
/** Halos thinner than this don't carry a label on their own. */
const HALO_WIDTH = 0.5;

function firstNumber(value: unknown): number {
  const n = valueOutputs(value).find((v): v is number => typeof v === "number");
  return n ?? 0;
}

type LabelRead = { layer: LayerSpecification; ratio: number; behind: Rgb[] };

/** Every visible text label's worst contrast against what's behind it (its halo counts). */
export function labelContrast(style: StyleSpecification): LabelRead[] {
  const land = landColors(style);
  if (!land.length) return [];
  const water = waterColors(style, land);
  const reads: LabelRead[] = [];
  for (const layer of style.layers) {
    if (layer.type !== "symbol" || !shown(layer) || !layer.layout?.["text-field"]) continue;
    // Text drawn on its own icon (a road shield) reads against the icon, not the map.
    if (layer.id.includes("shield") || layer.layout["icon-text-fit"] !== undefined) continue;
    const behind = WATER_LABEL.test(layer.id) && water.length ? water : land;
    const halo =
      firstNumber(paintOf(layer, "text-halo-width")) >= HALO_WIDTH
        ? colorsOf(paintOf(layer, "text-halo-color"), "rgba(0, 0, 0, 0)")
        : [];
    let worst = Infinity;
    for (const text of colorsOf(paintOf(layer, "text-color"), "#000000"))
      for (const b of behind) {
        const plain = contrastRatio(over(text, b), b);
        // A halo is drawn under the text: the text reads against it (over the background).
        const haloed = Math.max(
          0,
          ...halo.map((h) => {
            const ring = over(h, b);
            return contrastRatio(over(text, ring), ring);
          }),
        );
        worst = Math.min(worst, Math.max(plain, haloed));
      }
    if (worst < Infinity) reads.push({ layer, ratio: worst, behind });
  }
  return reads;
}

/**
 * The colour nudged toward black or white (whichever gets further from `against`), its alpha
 * kept, just until `ok`; the full black or white when nothing short of it is.
 */
function nudge(color: string, against: Rgb, ok: (c: Rgba) => boolean): string {
  const black = { r: 0, g: 0, b: 0 };
  const white = { r: 1, g: 1, b: 1 };
  const toward =
    contrastRatio(black, against) >= contrastRatio(white, against) ? "#000000" : "#ffffff";
  for (let k = 0.05; k < 1; k += 0.05) {
    const next = adjustColor(color, { tint: { color: toward, amount: k } });
    const n = next ? rgba(next) : null;
    if (next && n && ok(n)) return next;
  }
  return adjustColor(color, { tint: { color: toward, amount: 1 } }) ?? toward;
}

/**
 * A setProperty edit with every colour of the value that fails `ok` (against any of `behind`)
 * nudged until it passes; null when none fails.
 */
function fixColors(
  layer: LayerSpecification,
  name: string,
  behind: Rgb[],
  ok: (color: Rgb, behind: Rgb) => boolean,
): StyleEdit | null {
  const first = behind[0];
  if (!first) return null;
  const passes = (c: Rgba) => behind.every((b) => ok(over(c, b), b));
  let changed = false;
  const value = mapColors(paintOf(layer, name) ?? "#000000", (color) => {
    const c = rgba(color);
    if (!c || passes(c)) return null;
    changed = true;
    return nudge(color, first, passes);
  });
  return changed ? { op: "setProperty", layer: layer.id, kind: "paint", name, value } : null;
}

/** Smallest colour difference between any of two sets of colours. */
const closest = (a: Rgb[], b: Rgb[]) =>
  Math.min(Infinity, ...a.flatMap((x) => b.map((y) => deltaE(x, y))));

const MAJOR_ROAD = /^(road|bridge|tunnel)-(motorway|trunk|primary)/;

/** Major road layers, each with its casing beside it. */
function majorRoads(style: StyleSpecification) {
  const lines = style.layers.filter(
    (l) => l.type === "line" && shown(l) && MAJOR_ROAD.test(l.id) && !/label|shield/.test(l.id),
  );
  const fills = lines.filter((l) => !/case|casing/.test(l.id));
  return fills.map((fill) => ({
    fill,
    casing: lines.find((l) => l.id === `${fill.id}-case` || l.id === `${fill.id}-casing`),
  }));
}

/** How far the major roads stand out from the land: the average over roads (casing counts). */
function roadsApart(style: StyleSpecification, land: Rgb[]): number | null {
  const roads = majorRoads(style);
  if (!roads.length || !land.length) return null;
  const apart = roads.map(({ fill, casing }) =>
    Math.max(
      closest(
        colorsOf(paintOf(fill, "line-color"), "#000000").map((c) => over(c, land[0]!)),
        land,
      ),
      casing
        ? closest(
            colorsOf(paintOf(casing, "line-color"), "#000000").map((c) => over(c, land[0]!)),
            land,
          )
        : 0,
    ),
  );
  return apart.reduce((s, x) => s + x, 0) / apart.length;
}

const names = (layers: string[]) =>
  layers.length <= 3
    ? layers.join(", ")
    : `${layers.slice(0, 3).join(", ")} and ${layers.length - 3} more`;

/** How much worse a reading must get to count as the changes' doing (not rounding). */
const WORSE_RATIO = 0.25;
const WORSE_DELTA = 2;

/** Problems the changes made (`before` → `after`), each with edits that fix it. */
export function qualityIssues(
  before: StyleSpecification,
  after: StyleSpecification,
): QualityIssue[] {
  const issues: QualityIssue[] = [];

  /* Labels: below AA now, and worse than they were. */
  const was = new Map(labelContrast(before).map((r) => [r.layer.id, r.ratio]));
  const hard = labelContrast(after).filter(
    (r) => r.ratio < LABEL_CONTRAST && r.ratio < (was.get(r.layer.id) ?? Infinity) - WORSE_RATIO,
  );
  if (hard.length) {
    const worst = Math.min(...hard.map((r) => r.ratio));
    issues.push({
      id: "labels",
      title: `${hard.length} label layer${hard.length === 1 ? " is" : "s are"} hard to read`,
      detail: `${names(hard.map((r) => r.layer.id))}: text contrast down to ${worst.toFixed(1)}:1 against what's behind it (needs ${LABEL_CONTRAST}:1).`,
      layers: hard.map((r) => r.layer.id),
      fix: hard
        .map((r) =>
          fixColors(
            r.layer,
            "text-color",
            r.behind,
            (c, b) => contrastRatio(c, b) >= LABEL_CONTRAST,
          ),
        )
        .filter((e): e is StyleEdit => e !== null),
    });
  }

  /* Water and land. */
  const landBefore = landColors(before);
  const land = landColors(after);
  const water = waterLayer(after);
  if (water && land.length) {
    const now = closest(waterColors(after, land), land);
    const then = closest(waterColors(before, landBefore), landBefore);
    if (now < WATER_LAND_DELTA && now < then - WORSE_DELTA) {
      const fix = fixColors(
        water,
        "fill-color",
        land,
        (c, b) => deltaE(c, b) >= WATER_LAND_DELTA * 1.5,
      );
      issues.push({
        id: "water-land",
        title: "Water and land look almost the same",
        detail: `${water.id} is hard to tell from the land (colour difference ${now.toFixed(0)}, clear from ${WATER_LAND_DELTA}).`,
        layers: [water.id],
        fix: fix ? [fix] : [],
      });
    }
  }

  /* Major roads and land. */
  const roadsNow = roadsApart(after, land);
  const roadsThen = roadsApart(before, landBefore);
  if (
    roadsNow !== null &&
    roadsNow < ROADS_LAND_DELTA &&
    roadsNow < (roadsThen ?? Infinity) - WORSE_DELTA
  ) {
    const roads = majorRoads(after).map((r) => r.fill);
    issues.push({
      id: "roads-land",
      title: "Main roads blend into the land",
      detail: `${names(roads.map((l) => l.id))} barely stand out (colour difference ${roadsNow.toFixed(0)}, clear from ${ROADS_LAND_DELTA}).`,
      layers: roads.map((l) => l.id),
      fix: roads
        .map((l) =>
          fixColors(l, "line-color", land, (c, b) => deltaE(c, b) >= ROADS_LAND_DELTA * 2),
        )
        .filter((e): e is StyleEdit => e !== null),
    });
  }

  return issues;
}
