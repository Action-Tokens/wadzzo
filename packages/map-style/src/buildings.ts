import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { firstColor } from "./classic-groups";
import { scaleValue } from "./scale";

/**
 * The Wadzzo 3D template's textured buildings (`wadzzo-walls`, `wadzzo-roofs`): wall texture or
 * colour, roof colour, height and opacity (docs/map-editor §8.3).
 */

export const WADZZO_WALLS = "wadzzo-walls";
export const WADZZO_ROOFS = "wadzzo-roofs";

type Layer = { id: string; paint?: Record<string, unknown>; metadata?: Record<string, unknown> };

const find = (style: StyleSpecification, id: string) =>
  (style.layers as Layer[]).find((l) => l.id === id);

export const hasWadzzoBuildings = (style: StyleSpecification) =>
  !!find(style, WADZZO_WALLS) || !!find(style, WADZZO_ROOFS);

export type BuildingsState = {
  /** Walls use the template's window textures. */
  textured: boolean;
  wallColor: string | null;
  roofColor: string | null;
  /** The roof colour is an expression (the template's four shades); roofColor is a sample. */
  roofVaries: boolean;
  height: number;
  opacity: number;
};

const BASE = "wz:base";
const SCALE = "wz:scale";
const PATTERN = "fill-extrusion-pattern";

export function readBuildings(style: StyleSpecification): BuildingsState {
  const walls = find(style, WADZZO_WALLS);
  const roofs = find(style, WADZZO_ROOFS);
  const color = (l?: Layer) => {
    const c = l?.paint?.["fill-extrusion-color"];
    return typeof c === "string" ? c : null;
  };
  const opacity =
    walls?.paint?.["fill-extrusion-opacity"] ?? roofs?.paint?.["fill-extrusion-opacity"];
  const height = walls?.metadata?.[SCALE] ?? roofs?.metadata?.[SCALE];
  return {
    textured: walls?.paint?.[PATTERN] !== undefined,
    wallColor: color(walls),
    roofColor: color(roofs) ?? firstColor(roofs?.paint?.["fill-extrusion-color"]),
    roofVaries: color(roofs) === null && roofs?.paint?.["fill-extrusion-color"] !== undefined,
    height: typeof height === "number" ? height : 1,
    opacity: typeof opacity === "number" ? opacity : 1,
  };
}

/** Walls: texture on (the template's pattern, kept in metadata while off) or a flat colour. */
export function setWallTexture(style: StyleSpecification, on: boolean) {
  const walls = find(style, WADZZO_WALLS);
  if (!walls) return;
  walls.paint ??= {};
  walls.metadata ??= {};
  const bases = ((walls.metadata[BASE] as Record<string, unknown> | undefined) ??= {});
  if (on) {
    if (bases[PATTERN] !== undefined) walls.paint[PATTERN] = bases[PATTERN];
    delete bases[PATTERN];
  } else if (walls.paint[PATTERN] !== undefined) {
    bases[PATTERN] = walls.paint[PATTERN];
    delete walls.paint[PATTERN];
    walls.paint["fill-extrusion-color"] ??= "#d9ddd6";
  }
}

export function setWallColor(style: StyleSpecification, color: string) {
  const walls = find(style, WADZZO_WALLS);
  if (!walls) return;
  setWallTexture(style, false);
  (walls.paint ??= {})["fill-extrusion-color"] = color;
}

export function setRoofColor(style: StyleSpecification, color: string) {
  const roofs = find(style, WADZZO_ROOFS);
  if (roofs) (roofs.paint ??= {})["fill-extrusion-color"] = color;
}

export function setBuildingsOpacity(style: StyleSpecification, opacity: number) {
  for (const l of [find(style, WADZZO_WALLS), find(style, WADZZO_ROOFS)]) {
    if (!l) continue;
    l.paint ??= {};
    if (opacity >= 1) delete l.paint["fill-extrusion-opacity"];
    else l.paint["fill-extrusion-opacity"] = opacity;
  }
}

/** Height × k for walls and roofs (base and top), from the template's values. */
export function setBuildingsHeight(style: StyleSpecification, k: number) {
  for (const l of [find(style, WADZZO_WALLS), find(style, WADZZO_ROOFS)]) {
    if (!l) continue;
    l.paint ??= {};
    l.metadata ??= {};
    const bases = ((l.metadata[BASE] as Record<string, unknown> | undefined) ??= {});
    for (const prop of ["fill-extrusion-height", "fill-extrusion-base"]) {
      if (l.paint[prop] === undefined && bases[prop] === undefined) continue;
      if (!(prop in bases)) bases[prop] = l.paint[prop];
      l.paint[prop] = scaleValue(bases[prop], k);
      if (k === 1) delete bases[prop];
    }
    if (k === 1) delete l.metadata[SCALE];
    else l.metadata[SCALE] = k;
  }
}
