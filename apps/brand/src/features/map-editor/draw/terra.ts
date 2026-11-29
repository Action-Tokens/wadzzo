"use client";

import type mapboxgl from "mapbox-gl";
import {
  TerraDraw,
  TerraDrawCircleMode,
  TerraDrawFreehandMode,
  TerraDrawLineStringMode,
  TerraDrawPointMode,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawRenderMode,
  TerraDrawSelectMode,
  type GeoJSONStoreFeatures,
  type HexColor,
} from "terra-draw";
import { TerraDrawMapboxGLAdapter } from "terra-draw-mapbox-gl-adapter";

import {
  drawId,
  parseColor,
  resolveDrawStyle,
  roundGeometry,
  type DrawFeature,
  type DrawLayer,
  type DrawStyle,
  type Theme,
} from "@wadzzo/map-style";

import type { DrawTool } from "../state/editor-store";

/**
 * terra-draw for the draw layer being edited (docs/map-editor §8.5). Our features keep their
 * `properties.id` as the terra-draw id; the terra-draw mode is derived from the geometry when a
 * layer is loaded (circles and rectangles come back as polygons).
 */

/** Prefix of terra-draw's own sources/layers on the map (kept through style diffs). */
export const TERRA_PREFIX = "wz-td";

const DRAW_MODES = [
  "point",
  "text",
  "linestring",
  "polygon",
  "circle",
  "rectangle",
  "freehand",
] as const;
type DrawModeName = (typeof DRAW_MODES)[number];
const isDrawMode = (m: unknown): m is DrawModeName => DRAW_MODES.includes(m as DrawModeName);

/** The editor's tool → terra-draw's mode name. */
export function terraMode(tool: DrawTool): string {
  if (tool === "inspect") return "static";
  return tool;
}

const GUIDANCE = [
  "midPoint",
  "selectionPoint",
  "coordinatePoint",
  "snappingPoint",
  "closingPoint",
  "currentlyDrawing",
];

/** Finished features we own (no guidance points, nothing half-drawn). */
export const isOwnFeature = (f: GeoJSONStoreFeatures) =>
  isDrawMode(f.properties.mode) && !GUIDANCE.some((k) => f.properties[k]);

const hex = (c: string | undefined, fallback: HexColor): HexColor =>
  (parseColor(c)?.hex as HexColor | undefined) ?? fallback;

export type LookFn = (featureId: string | number | undefined) => Required<DrawStyle>;

/** Mode styles that follow each feature's look (the layer's style plus its own override). */
function styles(look: LookFn) {
  const s = (f: GeoJSONStoreFeatures) => look(f.id);
  const fill = {
    fillColor: (f: GeoJSONStoreFeatures) => hex(s(f).fillColor, "#39ff88"),
    fillOpacity: (f: GeoJSONStoreFeatures) => s(f).fillOpacity,
    outlineColor: (f: GeoJSONStoreFeatures) => hex(s(f).lineColor, "#39ff88"),
    outlineWidth: (f: GeoJSONStoreFeatures) => s(f).lineWidth,
  };
  return {
    point: {
      pointColor: (f: GeoJSONStoreFeatures) => hex(s(f).pointColor, "#39ff88"),
      pointWidth: (f: GeoJSONStoreFeatures) => s(f).pointRadius,
      pointOutlineColor: (f: GeoJSONStoreFeatures) => hex(s(f).pointStrokeColor, "#ffffff"),
      pointOutlineWidth: 2,
    },
    // Text is a point drawn as its label; while editing, a small hollow handle marks it.
    text: {
      pointColor: "#ffffff" as HexColor,
      pointWidth: 4,
      pointOutlineColor: (f: GeoJSONStoreFeatures) => hex(s(f).textColor, "#111111"),
      pointOutlineWidth: 2,
    },
    linestring: {
      lineStringColor: (f: GeoJSONStoreFeatures) => hex(s(f).lineColor, "#39ff88"),
      lineStringWidth: (f: GeoJSONStoreFeatures) => s(f).lineWidth,
    },
    polygon: fill,
    circle: fill,
    rectangle: fill,
    freehand: fill,
  };
}

const EDITABLE = {
  feature: {
    draggable: true,
    rotateable: true,
    scaleable: true,
    coordinates: { draggable: true, midpoints: true, deletable: true, snappable: true },
  },
};
const MOVABLE = { feature: { draggable: true, rotateable: true, scaleable: true } };

export function createTerraDraw(map: mapboxgl.Map, look: LookFn): TerraDraw {
  const st = styles(look);
  const draw = new TerraDraw({
    adapter: new TerraDrawMapboxGLAdapter({ map, prefixId: TERRA_PREFIX }),
    idStrategy: {
      isValidId: (id) => typeof id === "string" && id.length > 0,
      getId: () => drawId("f"),
    },
    modes: [
      new TerraDrawSelectMode({
        // Delete, Escape etc. are the editor's shortcuts (they go through undo).
        keyEvents: null,
        flags: {
          point: { feature: { draggable: true } },
          text: { feature: { draggable: true } },
          linestring: EDITABLE,
          polygon: EDITABLE,
          freehand: EDITABLE,
          circle: MOVABLE,
          rectangle: MOVABLE,
        },
        styles: {
          selectedPolygonColor: "#ffffff",
          selectedPolygonFillOpacity: 0.15,
          selectedPolygonOutlineColor: "#ffffff",
          selectedPolygonOutlineWidth: 3,
          selectedLineStringColor: "#ffffff",
          selectedLineStringWidth: 4,
          selectedPointColor: "#ffffff",
          selectedPointOutlineColor: "#111111",
          selectedPointWidth: 7,
          selectionPointColor: "#ffffff",
          selectionPointOutlineColor: "#111111",
          selectionPointWidth: 5,
          midPointColor: "#111111",
          midPointOutlineColor: "#ffffff",
          midPointWidth: 3,
        },
      }),
      new TerraDrawPointMode({ styles: st.point }),
      new TerraDrawPointMode({ modeName: "text", styles: st.text }),
      new TerraDrawLineStringMode({ styles: st.linestring, snapping: { toCoordinate: true } }),
      new TerraDrawPolygonMode({ styles: st.polygon, snapping: { toCoordinate: true } }),
      new TerraDrawRectangleMode({ styles: st.rectangle }),
      new TerraDrawCircleMode({ styles: st.circle }),
      new TerraDrawFreehandMode({ styles: st.freehand }),
      new TerraDrawRenderMode({ modeName: "static", styles: {} }),
    ],
  });
  draw.start();
  return draw;
}

/** Re-render with the current looks (after a layer or feature style change). */
export function restyle(draw: TerraDraw, look: LookFn) {
  const st = styles(look);
  for (const mode of [
    "point",
    "text",
    "linestring",
    "polygon",
    "circle",
    "rectangle",
    "freehand",
  ] as const)
    draw.updateModeOptions<typeof TerraDrawPointMode>(mode, { styles: st[mode] as never });
}

/** The terra-draw mode a stored feature is edited in. */
function modeFor(f: DrawFeature): DrawModeName | null {
  switch (f.geometry.type) {
    case "Point":
      return f.properties.kind === "text" ? "text" : "point";
    case "LineString":
      return "linestring";
    case "Polygon":
      return "polygon";
    default:
      return null; // Multi* geometries aren't editable; they stay in the doc untouched.
  }
}

/** Loads a layer; returns the ids terra-draw refused (kept in the doc as they are). */
export function loadLayer(draw: TerraDraw, layer: DrawLayer): Set<string> {
  draw.clear();
  const refused = new Set<string>();
  const features: GeoJSONStoreFeatures[] = [];
  for (const f of layer.features) {
    const mode = modeFor(f);
    if (!mode) {
      refused.add(f.properties.id);
      continue;
    }
    features.push({
      type: "Feature",
      id: f.properties.id,
      geometry: f.geometry as GeoJSONStoreFeatures["geometry"],
      properties: { mode },
    });
  }
  for (const r of draw.addFeatures(features))
    if (!r.valid && typeof r.id === "string") refused.add(r.id);
  return refused;
}

/**
 * terra-draw's features → the layer's features: geometry from terra-draw, everything else (label,
 * note, style) from the doc; features terra-draw couldn't load are kept as they were.
 */
export function readLayer(draw: TerraDraw, layer: DrawLayer, refused: Set<string>): DrawFeature[] {
  const byId = new Map(layer.features.map((f) => [f.properties.id, f]));
  const out: DrawFeature[] = [];
  for (const f of draw.getSnapshot()) {
    if (!isOwnFeature(f) || typeof f.id !== "string") continue;
    const old = byId.get(f.id);
    const { kind: _k, ...rest } = old?.properties ?? { id: f.id };
    out.push({
      type: "Feature",
      geometry: roundGeometry(f.geometry),
      properties: {
        ...rest,
        id: f.id,
        ...(f.properties.mode === "text" ? { kind: "text" as const } : {}),
      },
    });
  }
  for (const id of refused) {
    const old = byId.get(id);
    if (old) out.push(old);
  }
  return out;
}

/** The look of one feature of `layer` in `theme`. */
export function featureLook(layer: DrawLayer | undefined, theme: Theme, featureId: unknown) {
  const f = layer?.features.find((x) => x.properties.id === featureId);
  return resolveDrawStyle(layer?.style ?? { light: {} }, theme, f?.properties.style);
}
