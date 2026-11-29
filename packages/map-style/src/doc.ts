import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import type { Feature, Geometry } from "geojson";

/**
 * The custom map's draft document (docs/map-editor §5.1). The editor edits this; publishing turns
 * it into two ready-to-load Mapbox styles with `buildStyle()`. GeoJSON here is standard [lng, lat].
 */

export type Theme = "light" | "dark";
export const THEMES: readonly Theme[] = ["light", "dark"];

export const TEMPLATE_IDS = [
  "wadzzo-3d",
  "standard",
  "standard-satellite",
  "streets",
  "outdoors",
  "satellite",
  "light",
  "dark",
  "faded",
  "monochrome",
  "satellite-classic",
  "navigation-day",
  "navigation-night",
  "blank",
  "imported",
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export type MapView = { center: [number, number]; zoom: number; pitch: number; bearing: number };

export type MapDoc = {
  schema: 1;
  template: TemplateId;
  /** Full style per theme. Simple and Advanced mode both edit these. Created from the template. */
  styles: Record<Theme, StyleSpecification>;
  /** Drawn content, shared by both themes. Injected into the styles by buildStyle(). */
  drawings: DrawLayer[];
  /** Opening camera for this map (viewers keep their own position when switching). */
  view?: MapView;
};

export type DrawStyle = {
  fillColor?: string;
  fillOpacity?: number;
  lineColor?: string;
  lineWidth?: number;
  lineDash?: number[];
  lineOpacity?: number;
  pointColor?: string;
  pointRadius?: number;
  pointStrokeColor?: string;
  textColor?: string;
  textSize?: number;
  textHaloColor?: string;
  textHaloWidth?: number;
};

export type DrawProps = {
  id: string;
  /** Points: next to the point; polygons: at the centre; lines: along the line. */
  label?: string;
  /** Shown in a popup when tapped (fan map + embed). */
  note?: string;
  /** "text": a point drawn as its label only, with no dot. */
  kind?: "text";
  /** Per-feature override of DrawStyle keys (Advanced), per theme like the layer's. */
  style?: Partial<Record<Theme, DrawStyle>>;
};

export type DrawFeature = Feature<Geometry, DrawProps>;

export type DrawLayer = {
  /** Style ids derive from it: `wz-draw-${id}-fill|line|circle|label|label-line`. */
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  minzoom?: number;
  maxzoom?: number;
  /** Per-theme style; dark falls back to light for any key that isn't set. */
  style: { light: DrawStyle; dark?: DrawStyle };
  features: DrawFeature[];
};

/** What publishing stores on the map row and what the style endpoint serves. */
export type BuiltMap = {
  light: StyleSpecification;
  dark: StyleSpecification;
  view?: MapView;
};

/** Ids that belong to drawn content and our pins: never in `styles.*` (sources or layers). */
export const RESERVED_ID_PREFIXES = ["wz-draw-", "wz-pin"] as const;

export const isReservedId = (id: string) => RESERVED_ID_PREFIXES.some((p) => id.startsWith(p));

export type { LayerSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
