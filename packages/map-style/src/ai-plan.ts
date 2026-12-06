import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import type { MapStylePlan, MapStylePlanPart, StyleEdit } from "@wadzzo/agent-contract";

import { fontsInStyle } from "./assets";
import { layerFolderOf } from "./layers";
import { STANDARD_OPTION_SPECS } from "./standard-options";

/**
 * Ask AI for large requests: a plan splits the request into parts, and each part is done by its
 * own model call that sees only its layer groups, in full detail. These are the pure pieces: what
 * the planner sees, how its plan is cleaned, and the style each part works on.
 */

/** Plan groups that aren't layer groups. */
export const BASEMAP_GROUP = "Basemap options";
export const SETTINGS_GROUP = "Map settings";

/** Most parts a plan may have (each is a model call). */
export const MAX_PLAN_PARTS = 8;

const isDrawn = (id: string) => id.startsWith("wz-draw-");
const groupName = (layer: StyleSpecification["layers"][number]) => layerFolderOf(layer).title;

/** The map's layer groups for the planner: name, size, what they draw and a few layer ids. */
export function planContextForAi(style: StyleSpecification) {
  const groups = new Map<
    string,
    { name: string; layers: number; types: Set<string>; examples: string[] }
  >();
  for (const l of style.layers) {
    if (isDrawn(l.id)) continue;
    const name = groupName(l);
    const g = groups.get(name) ?? { name, layers: 0, types: new Set<string>(), examples: [] };
    g.layers++;
    g.types.add(l.type);
    if (g.examples.length < 4) g.examples.push(l.id);
    groups.set(name, g);
  }
  const root = style as unknown as Record<string, unknown>;
  return {
    kind: style.imports?.length ? ("standard" as const) : ("classic" as const),
    layerGroups: [...groups.values()].map((g) => ({ ...g, types: [...g.types] })),
    ...(style.imports?.length ? { basemapOptions: Object.keys(STANDARD_OPTION_SPECS) } : {}),
    settingsInUse: ["projection", "fog", "lights", "terrain", "snow", "rain"].filter(
      (k) => root[k] !== undefined,
    ),
    fonts: fontsInStyle(style).map((f) => f.stack[0]),
  };
}

/** Every name a plan part may list in `groups`. */
export function planGroupNames(style: StyleSpecification): string[] {
  const names = new Set<string>();
  for (const l of style.layers) if (!isDrawn(l.id)) names.add(groupName(l));
  if (style.imports?.length) names.add(BASEMAP_GROUP);
  names.add(SETTINGS_GROUP);
  return [...names];
}

type RawPart = { title?: unknown; instruction?: unknown; groups?: unknown };

/**
 * A plan as the model (or the person editing it) wrote it, made safe: known group names only
 * (case-insensitive), trimmed text, at most MAX_PLAN_PARTS parts with ids p1, p2… A plan with
 * no usable part becomes one part covering the whole request.
 */
export function cleanPlan(
  raw: { summary?: unknown; parts?: unknown },
  style: StyleSpecification,
  request: string,
): MapStylePlan {
  const known = new Map(planGroupNames(style).map((n) => [n.toLowerCase(), n]));
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const parts: MapStylePlanPart[] = [];
  for (const p of Array.isArray(raw.parts) ? (raw.parts as RawPart[]) : []) {
    const instruction = text(p.instruction, 500);
    if (!instruction) continue;
    const groups = Array.isArray(p.groups)
      ? [
          ...new Set(
            p.groups
              .map((g) => (typeof g === "string" ? known.get(g.trim().toLowerCase()) : undefined))
              .filter((g): g is string => Boolean(g)),
          ),
        ]
      : [];
    parts.push({
      id: `p${parts.length + 1}`,
      title: text(p.title, 60) || instruction.slice(0, 40),
      instruction,
      groups,
    });
    if (parts.length >= MAX_PLAN_PARTS) break;
  }
  const summary = text(raw.summary, 400);
  if (!parts.length)
    return {
      summary,
      parts: [{ id: "p1", title: "Your request", instruction: request.slice(0, 500), groups: [] }],
    };
  return { summary, parts };
}

/**
 * The style a part works on: only its layer groups (all of them when it lists none, or only
 * basemap / settings groups). Imports and whole-map settings stay, so the edit checks still run
 * against the real map.
 */
export function styleForPart(
  style: StyleSpecification,
  groups: readonly string[],
): StyleSpecification {
  const layerGroups = groups.filter((g) => g !== BASEMAP_GROUP && g !== SETTINGS_GROUP);
  if (!groups.length) return style;
  const wanted = new Set(layerGroups);
  return { ...style, layers: style.layers.filter((l) => wanted.has(groupName(l))) };
}

/**
 * A part's whole-map edit that names no scope covers the part's own groups, not the whole map
 * (the part only saw those). Everything else comes back as it is.
 */
export function confineEdit(edit: StyleEdit, groups: readonly string[]): StyleEdit {
  if (!groups.length) return edit;
  if (
    edit.op !== "adjustColors" &&
    edit.op !== "recolor" &&
    edit.op !== "scaleSizes" &&
    edit.op !== "setFontFamily"
  )
    return edit;
  if (edit.scope?.groups?.length || edit.scope?.layers?.length) return edit;
  return { ...edit, scope: { groups: [...groups] } };
}

/**
 * A plan kept to the groups the person chose ("only the roads and water"): each part keeps only
 * chosen groups, and a part left with none covers all of them. No scope: the plan as it is.
 */
export function scopePlan(plan: MapStylePlan, scope: readonly string[]): MapStylePlan {
  if (!scope.length) return plan;
  const chosen = new Set(scope);
  return {
    ...plan,
    parts: plan.parts.map((p) => {
      const groups = p.groups.filter((g) => chosen.has(g));
      return { ...p, groups: groups.length ? groups : [...scope] };
    }),
  };
}

/**
 * Whether an edit changes something outside the groups the person chose. Layer edits go by the
 * layer's group (an unknown layer is left to the other checks), basemap options by "Basemap
 * options", fog / terrain / projection by "Map settings". A font swap reaches every label, so
 * it's outside any scope; whole-map edits are limited by their own scope (see confineEdit).
 */
export function outsideScope(
  style: StyleSpecification,
  edit: StyleEdit,
  scope: readonly string[],
): boolean {
  if (!scope.length) return false;
  const chosen = new Set(scope);
  switch (edit.op) {
    case "setConfig":
      return !chosen.has(BASEMAP_GROUP);
    case "setRoot":
      return !chosen.has(SETTINGS_GROUP);
    case "replaceFont":
      return true;
    case "adjustColors":
    case "recolor":
    case "scaleSizes":
    case "setFontFamily":
      return false;
    default: {
      const layer = style.layers.find((l) => l.id === edit.layer);
      return layer ? !chosen.has(groupName(layer)) : false;
    }
  }
}
