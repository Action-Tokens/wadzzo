import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from "@mapbox/mapbox-gl-style-spec";

import type { BuiltMap, DrawLayer, DrawStyle, MapDoc, Theme } from "./doc";

/**
 * MapDoc → Mapbox style (docs/map-editor §5.1). Pure: deep-clones the theme's style and appends
 * one GeoJSON source per visible draw layer (`wz-draw-${id}`) with its fill / line / circle /
 * label layers. Each feature carries its resolved look as flat `wz*` properties (GeoJSON sources
 * can't read nested objects in expressions), so per-feature overrides need no extra layers.
 */

export const DEFAULT_DRAW_STYLE: Required<DrawStyle> = {
  fillColor: "#39ff88",
  fillOpacity: 0.25,
  lineColor: "#39ff88",
  lineWidth: 3,
  lineDash: [],
  lineOpacity: 1,
  pointColor: "#39ff88",
  pointRadius: 6,
  pointStrokeColor: "#ffffff",
  textColor: "#111111",
  textSize: 14,
  textHaloColor: "#ffffff",
  textHaloWidth: 1.5,
};

const DARK_TEXT: Partial<DrawStyle> = { textColor: "#f5f5f5", textHaloColor: "#111111" };

/** A draw layer's look in `theme`: dark falls back to light, then to the defaults. */
export function resolveDrawStyle(
  style: DrawLayer["style"],
  theme: Theme,
  override?: Partial<Record<Theme, DrawStyle>>,
): Required<DrawStyle> {
  const base = theme === "dark" ? { ...DEFAULT_DRAW_STYLE, ...DARK_TEXT } : DEFAULT_DRAW_STYLE;
  return {
    ...base,
    ...defined(style.light),
    ...(theme === "dark" ? defined(style.dark) : {}),
    ...defined(override?.light),
    ...(theme === "dark" ? defined(override?.dark) : {}),
  };
}

const defined = <T extends object>(o: T | undefined): Partial<T> =>
  o ? (Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>) : {};

export const drawSourceId = (layerId: string) => `wz-draw-${layerId}`;
export const DRAW_LAYER_SUFFIXES = ["fill", "line", "circle", "label", "label-line"] as const;
export const drawLayerIds = (layerId: string) =>
  DRAW_LAYER_SUFFIXES.map((s) => `${drawSourceId(layerId)}-${s}`);

/** True for a style layer made from drawn content (for popups on tap). */
export const isDrawStyleLayer = (id: string) => id.startsWith("wz-draw-");

const get = (key: string): ExpressionSpecification => ["get", key];
const isPolygon: FilterSpecification = [
  "match",
  ["geometry-type"],
  ["Polygon", "MultiPolygon"],
  true,
  false,
];
const isLine: FilterSpecification = [
  "match",
  ["geometry-type"],
  ["LineString", "MultiLineString"],
  true,
  false,
];
const isPoint: FilterSpecification = [
  "match",
  ["geometry-type"],
  ["Point", "MultiPoint"],
  true,
  false,
];
const hasLabel: FilterSpecification = ["!=", ["coalesce", ["get", "label"], ""], ""];

function drawStyleLayers(layer: DrawLayer, slot: string | undefined, dash: number[]) {
  const source = drawSourceId(layer.id);
  const zoom = {
    ...(layer.minzoom !== undefined ? { minzoom: layer.minzoom } : {}),
    ...(layer.maxzoom !== undefined ? { maxzoom: layer.maxzoom } : {}),
  };
  const common = { source, ...zoom, ...(slot ? { slot } : {}) };
  const text = {
    "text-color": get("wzTextColor"),
    "text-halo-color": get("wzTextHaloColor"),
    "text-halo-width": get("wzTextHaloWidth"),
  } as const;
  const layers: LayerSpecification[] = [
    {
      ...common,
      id: `${source}-fill`,
      type: "fill",
      filter: isPolygon,
      paint: { "fill-color": get("wzFillColor"), "fill-opacity": get("wzFillOpacity") },
    },
    {
      ...common,
      id: `${source}-line`,
      type: "line",
      filter: ["any", isLine, isPolygon] as FilterSpecification,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": get("wzLineColor"),
        "line-width": get("wzLineWidth"),
        "line-opacity": get("wzLineOpacity"),
        ...(dash.length ? { "line-dasharray": dash } : {}),
      },
    },
    {
      ...common,
      id: `${source}-circle`,
      type: "circle",
      filter: ["all", isPoint, ["!=", ["get", "kind"], "text"]] as FilterSpecification,
      paint: {
        "circle-color": get("wzPointColor"),
        "circle-radius": get("wzPointRadius"),
        "circle-stroke-color": get("wzPointStrokeColor"),
        "circle-stroke-width": 2,
      },
    },
    {
      ...common,
      id: `${source}-label`,
      type: "symbol",
      filter: ["all", ["any", isPoint, isPolygon], hasLabel] as FilterSpecification,
      layout: {
        "text-field": get("label"),
        "text-size": get("wzTextSize"),
        "text-anchor": ["case", ["==", ["get", "kind"], "text"], "center", "left"],
        "text-offset": [
          "case",
          ["==", ["get", "kind"], "text"],
          ["literal", [0, 0]],
          ["literal", [0.8, 0]],
        ],
        "text-allow-overlap": true,
        "text-max-width": 12,
      },
      paint: text,
    },
    {
      ...common,
      id: `${source}-label-line`,
      type: "symbol",
      filter: ["all", isLine, hasLabel] as FilterSpecification,
      layout: {
        "text-field": get("label"),
        "text-size": get("wzTextSize"),
        "symbol-placement": "line",
      },
      paint: text,
    },
  ];
  return layers;
}

function drawSourceData(layer: DrawLayer, theme: Theme) {
  return {
    type: "FeatureCollection" as const,
    features: layer.features.map((f) => {
      const s = resolveDrawStyle(layer.style, theme, f.properties.style);
      const { style: _override, ...props } = f.properties;
      return {
        type: "Feature" as const,
        geometry: f.geometry,
        properties: {
          ...props,
          drawLayer: layer.id,
          wzFillColor: s.fillColor,
          wzFillOpacity: s.fillOpacity,
          wzLineColor: s.lineColor,
          wzLineWidth: s.lineWidth,
          wzLineOpacity: s.lineOpacity,
          wzPointColor: s.pointColor,
          wzPointRadius: s.pointRadius,
          wzPointStrokeColor: s.pointStrokeColor,
          wzTextColor: s.textColor,
          wzTextSize: s.textSize,
          wzTextHaloColor: s.textHaloColor,
          wzTextHaloWidth: s.textHaloWidth,
        },
      };
    }),
  };
}

/** Mapbox Standard and styles built on it have imports and slots: drawn content goes in "top". */
export const hasImports = (style: StyleSpecification) =>
  Array.isArray(style.imports) && style.imports.length > 0;

export type BuildOptions = {
  /** Leave out these draw layers' shapes (the editor draws the one being edited itself); their labels stay. */
  skipDrawLayers?: readonly string[];
};

const LABEL_SUFFIXES = ["-label", "-label-line"];

/**
 * A style's own camera (`center`, `zoom`, `pitch`, `bearing`): the viewer's map decides where it
 * looks, and Mapbox would otherwise jump to the template's place when the style loads.
 */
export function withoutCamera<S extends StyleSpecification>(style: S): S {
  const { center: _c, zoom: _z, pitch: _p, bearing: _b, ...rest } = style;
  return rest as S;
}

/** The style viewers load for `theme`: the theme's style plus the drawn content, no camera. */
export function buildStyle(doc: MapDoc, theme: Theme, opts: BuildOptions = {}): StyleSpecification {
  const style = withoutCamera(structuredClone(doc.styles[theme]));
  const slot = hasImports(style) ? "top" : undefined;
  style.sources = { ...style.sources };
  style.layers = [...style.layers];
  for (const layer of doc.drawings) {
    if (!layer.visible) continue;
    const labelsOnly = opts.skipDrawLayers?.includes(layer.id) ?? false;
    style.sources[drawSourceId(layer.id)] = {
      type: "geojson",
      data: drawSourceData(layer, theme) as never,
      promoteId: "id",
    };
    const dash = resolveDrawStyle(layer.style, theme).lineDash;
    const layers = drawStyleLayers(layer, slot, dash);
    style.layers.push(
      ...(labelsOnly ? layers.filter((l) => LABEL_SUFFIXES.some((s) => l.id.endsWith(s))) : layers),
    );
  }
  return style;
}

/** Publishing output: both themes and the opening view. */
export function buildMap(doc: MapDoc): BuiltMap {
  return {
    light: buildStyle(doc, "light"),
    dark: buildStyle(doc, "dark"),
    ...(doc.view ? { view: doc.view } : {}),
  };
}
