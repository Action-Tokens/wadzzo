// src/map-style/convert.ts — the model's answer (strict JSON schema) → StyleEdit[].
//
// OpenAI's strict structured output can't hold free-form JSON, so values come back as JSON
// text (`valueJson`) and are parsed here. Anything malformed is skipped with a reason; the map
// checks (`checkStyleEdits`) come after.

import { z } from "zod";
import { SCALABLE_PROPERTIES, type EditScope, type StyleEdit } from "@wadzzo/agent-contract";

export const OPS = [
  "setProperty",
  "setVisibility",
  "setFilter",
  "setZoomRange",
  "setConfig",
  "setRoot",
  "replaceFont",
  "adjustColors",
  "recolor",
  "scaleSizes",
  "setFontFamily",
] as const;

const ROOT_KEYS = ["fog", "lights", "terrain", "projection", "snow", "rain"] as const;

/** A whole new look for a classic style can touch every layer, some twice (fill + label colours). */
export const MAX_EDITS = 220;

/** One edit as the model writes it: every field present, unused ones null (strict mode). */
export const modelEdit = z.object({
  op: z.enum(OPS),
  layer: z.string().nullable().describe("Layer id, exactly as listed (layer edits)"),
  kind: z.enum(["paint", "layout"]).nullable().describe("setProperty: paint or layout"),
  name: z.string().nullable().describe("setProperty: property name, e.g. fill-color"),
  valueJson: z
    .string()
    .nullable()
    .describe(
      "The value (setProperty, setFilter, setRoot, setConfig): colours, words, numbers written plainly without quotes; expressions and objects as JSON. null clears or turns off.",
    ),
  visible: z.boolean().nullable().describe("setVisibility"),
  minzoom: z.number().nullable().describe("setZoomRange"),
  maxzoom: z.number().nullable().describe("setZoomRange"),
  importId: z.string().nullable().describe("setConfig: the basemap import id"),
  key: z
    .string()
    .nullable()
    .describe("setConfig: option name; setRoot: fog, lights, terrain, projection, snow or rain"),
  fromFont: z.array(z.string()).nullable().describe("replaceFont: the font stack in use"),
  toFont: z.array(z.string()).nullable().describe("replaceFont: the new font stack"),
  scopeGroups: z
    .array(z.string())
    .nullable()
    .describe(
      "adjustColors, recolor, scaleSizes, setFontFamily: layer group names (from groups) the edit covers; with scopeLayers null too, the whole map",
    ),
  scopeLayers: z
    .array(z.string())
    .nullable()
    .describe("Same four edits: layer ids the edit covers, besides scopeGroups"),
  hue: z.number().nullable().describe("adjustColors: degrees to turn the colour wheel, e.g. 20"),
  saturation: z
    .number()
    .nullable()
    .describe("adjustColors: saturation multiplier (1 = same, 0.7 = duller, 0 = grey)"),
  lightness: z
    .number()
    .nullable()
    .describe("adjustColors: lightness multiplier (0.7 = darker, 1.2 = lighter)"),
  tintColor: z.string().nullable().describe("adjustColors: colour to blend toward, e.g. #ff9a3c"),
  tintAmount: z.number().nullable().describe("adjustColors: how far to blend, 0 to 1"),
  fromColor: z.string().nullable().describe("recolor: the colour family to move, e.g. #0000ff"),
  toColor: z.string().nullable().describe("recolor: the colour to move it to, e.g. #008080"),
  tolerance: z
    .number()
    .nullable()
    .describe("recolor: how far (degrees of hue) from fromColor still counts; default 30"),
  sizeProperty: z
    .enum(SCALABLE_PROPERTIES)
    .nullable()
    .describe("scaleSizes: which size to multiply (required for scaleSizes)"),
  factor: z.number().nullable().describe("scaleSizes: multiplier, 0.1 to 10 (1.4 = 40% bigger)"),
  family: z
    .string()
    .nullable()
    .describe("setFontFamily: a font family, e.g. Roboto, Open Sans, DIN Pro, Montserrat"),
});

export const modelAnswer = z.object({
  summary: z.string().describe("One or two sentences for the person: what the changes do"),
  edits: z.array(modelEdit).max(MAX_EDITS),
});

export type ModelEdit = z.infer<typeof modelEdit>;

/** The start of a bad value, so a skipped edit says what the model sent. */
const sample = (text: string | null) => {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length > 80 ? `${t.slice(0, 80)}…` : t;
};

/**
 * Where the first JSON string, array or object in `text` ends (strings and escapes respected),
 * or -1. Models sometimes add stray brackets after a value, e.g. `"#112233"},{`.
 */
function firstValueEnd(text: string): number {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') {
        inString = false;
        if (depth === 0) return i + 1; // the value was just this string
      }
    } else if (c === '"') inString = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

/** A plain word, hex colour or colour function: nothing JSON would need to be read as such. */
const isBareText = (t: string) =>
  /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%+-]+\)|(?!(true|false|null)$)[a-z][a-z0-9 -]*)$/i.test(t);

const parseJson = (text: string | null): { ok: true; value: unknown } | { ok: false } => {
  if (text === null) return { ok: true, value: null };
  // The model often writes a text value without JSON quotes: hsl(220, 10%, 18%), #112233, round.
  // (The style checks still refuse a value the property can't take.)
  if (isBareText(text.trim())) return { ok: true, value: text.trim() };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    // Keep a complete first value when only stray brackets follow it (e.g. `[…]}` or `[…]},{`).
    const t = text.trim();
    const end = /^[[{"]/.test(t) ? firstValueEnd(t) : -1;
    if (end > 0 && /^[\s\]}{,]*$/.test(t.slice(end))) {
      try {
        return { ok: true, value: JSON.parse(t.slice(0, end)) as unknown };
      } catch {
        // fall through
      }
    }
    return { ok: false };
  }
};

const isRootKey = (k: unknown): k is (typeof ROOT_KEYS)[number] => ROOT_KEYS.some((r) => r === k);

/**
 * Repairs what the model sometimes does with whole-map settings: one `setRoot` without a key
 * whose value holds several settings (`{"fog":…,"terrain":…}`), or the setting named in
 * `name`/`layer`. Gives one edit per setting; other edits come back unchanged.
 */
export function splitModelEdit(m: ModelEdit): ModelEdit[] {
  if (m.op !== "setRoot" || isRootKey(m.key)) return [m];
  const named = [m.name, m.layer].find(isRootKey);
  if (named) return [{ ...m, key: named }];
  const value = parseJson(m.valueJson);
  if (!value.ok || !value.value || typeof value.value !== "object") return [m];
  const entries = Object.entries(value.value);
  if (!entries.length || !entries.every(([k]) => isRootKey(k))) return [m];
  return entries.map(([key, v]) => ({ ...m, key, valueJson: JSON.stringify(v) }));
}

/** One model edit → a StyleEdit, or why it can't be one. */
export function toStyleEdit(m: ModelEdit): { edit: StyleEdit } | { reason: string } {
  const value = parseJson(m.valueJson);
  const needLayer = () => (m.layer ? null : { reason: `${m.op} needs a layer` });
  switch (m.op) {
    case "setProperty": {
      if (!m.layer || !m.name || !m.kind)
        return { reason: "setProperty needs a layer, kind and name" };
      if (!value.ok)
        return { reason: `The value for ${m.name} isn't valid JSON: ${sample(m.valueJson)}` };
      return {
        edit: { op: "setProperty", layer: m.layer, kind: m.kind, name: m.name, value: value.value },
      };
    }
    case "setVisibility":
      return (
        needLayer() ??
        (m.visible === null
          ? { reason: "setVisibility needs visible" }
          : { edit: { op: "setVisibility", layer: m.layer!, visible: m.visible } })
      );
    case "setFilter":
      if (!m.layer) return { reason: "setFilter needs a layer" };
      if (!value.ok) return { reason: `The filter isn't valid JSON: ${sample(m.valueJson)}` };
      return { edit: { op: "setFilter", layer: m.layer, filter: value.value } };
    case "setZoomRange":
      return (
        needLayer() ?? {
          edit: {
            op: "setZoomRange",
            layer: m.layer!,
            ...(m.minzoom !== null ? { minzoom: m.minzoom } : {}),
            ...(m.maxzoom !== null ? { maxzoom: m.maxzoom } : {}),
          },
        }
      );
    case "setConfig": {
      if (!m.importId || !m.key) return { reason: "setConfig needs importId and key" };
      const v = value.ok ? value.value : m.valueJson;
      // null puts the option back to its default.
      if (v !== null && typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean")
        return {
          reason: `${m.key} needs one text, number or true/false value, not an expression`,
        };
      return { edit: { op: "setConfig", importId: m.importId, key: m.key, value: v } };
    }
    case "setRoot": {
      const key = ROOT_KEYS.find((k) => k === m.key);
      if (!key) return { reason: `${m.key ?? "?"} isn't a map setting` };
      if (!value.ok)
        return { reason: `The value for ${key} isn't valid JSON: ${sample(m.valueJson)}` };
      return { edit: { op: "setRoot", key, value: value.value } };
    }
    case "replaceFont":
      if (!m.fromFont?.length || !m.toFont?.length)
        return { reason: "replaceFont needs both fonts" };
      return { edit: { op: "replaceFont", from: m.fromFont, to: m.toFont } };
    case "adjustColors": {
      if (
        m.hue === null &&
        m.saturation === null &&
        m.lightness === null &&
        !(m.tintColor && m.tintAmount !== null)
      )
        return { reason: "adjustColors needs a hue, saturation, lightness or tint" };
      return {
        edit: {
          op: "adjustColors",
          ...scopeOf(m),
          ...(m.hue !== null ? { hue: m.hue } : {}),
          ...(m.saturation !== null ? { saturation: m.saturation } : {}),
          ...(m.lightness !== null ? { lightness: m.lightness } : {}),
          ...(m.tintColor && m.tintAmount !== null
            ? { tint: { color: m.tintColor, amount: m.tintAmount } }
            : {}),
        },
      };
    }
    case "recolor":
      if (!m.fromColor || !m.toColor) return { reason: "recolor needs fromColor and toColor" };
      return {
        edit: {
          op: "recolor",
          ...scopeOf(m),
          from: m.fromColor,
          to: m.toColor,
          ...(m.tolerance !== null ? { tolerance: m.tolerance } : {}),
        },
      };
    case "scaleSizes": {
      const property = m.sizeProperty;
      if (!property)
        return {
          reason: `scaleSizes needs sizeProperty: one of ${SCALABLE_PROPERTIES.join(", ")}`,
        };
      if (m.factor === null) return { reason: "scaleSizes needs a factor" };
      return { edit: { op: "scaleSizes", ...scopeOf(m), property, factor: m.factor } };
    }
    case "setFontFamily":
      if (!m.family) return { reason: "setFontFamily needs a family" };
      return { edit: { op: "setFontFamily", ...scopeOf(m), family: m.family } };
  }
}

/** The scope a whole-map edit names (nothing when it names none: the whole map). */
function scopeOf(m: ModelEdit): { scope?: EditScope } {
  const groups = m.scopeGroups?.filter(Boolean) ?? [];
  const layers = m.scopeLayers?.filter(Boolean) ?? [];
  return groups.length || layers.length
    ? { scope: { ...(groups.length ? { groups } : {}), ...(layers.length ? { layers } : {}) } }
    : {};
}

/** What an edit changes, to tell whether a second try covered a failed one. */
export const targetOf = (e: object) => {
  const x = e as {
    op?: string;
    layer?: string | null;
    name?: string | null;
    key?: string | null;
    property?: string | null;
    scope?: EditScope;
    scopeGroups?: string[] | null;
    scopeLayers?: string[] | null;
    from?: string;
    fromColor?: string | null;
  };
  // Whole-map edits are told apart by where they apply (and which size or colour they change).
  const scope = JSON.stringify([
    x.scope?.groups ?? x.scopeGroups ?? [],
    x.scope?.layers ?? x.scopeLayers ?? [],
  ]);
  const bulk = ["adjustColors", "recolor", "scaleSizes", "setFontFamily"].includes(x.op ?? "");
  return [
    x.op,
    x.layer,
    x.name ?? x.key ?? x.property,
    bulk ? scope : null,
    bulk ? (x.from ?? x.fromColor) : null,
  ]
    .filter(Boolean)
    .join("|");
};

/** Whole-map edits come before specific ones, so a specific edit can still refine what they did. */
export function bulkFirst<T extends { op?: string }>(edits: T[]): T[] {
  const isBulk = (e: T) =>
    ["adjustColors", "recolor", "scaleSizes", "setFontFamily"].includes(e.op ?? "");
  return [...edits.filter(isBulk), ...edits.filter((e) => !isBulk(e))];
}

/** Edits to the same thing from different parts: the later part wins; whole-map edits go first. */
export function mergeParts(outcomes: StyleEdit[][]): StyleEdit[] {
  const byTarget = new Map<string, StyleEdit>();
  for (const edits of outcomes)
    for (const e of edits) {
      const t = targetOf(e);
      byTarget.delete(t);
      byTarget.set(t, e);
    }
  return bulkFirst([...byTarget.values()]);
}
