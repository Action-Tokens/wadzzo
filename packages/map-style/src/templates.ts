import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { AppError, ErrorCodes } from "@wadzzo/errors";

import type { MapDoc, TemplateId, Theme } from "./doc";

/**
 * Starting points for a new map (docs/map-editor §6.3). The server fetches each style's JSON from
 * the Mapbox Styles API and stores it in the new map's draft.
 */

export type MapTemplate = {
  id: Exclude<TemplateId, "imported">;
  name: string;
  description: string;
  /** mapbox://styles/{owner}/{id} per theme (one-theme templates use the same for both). */
  styles: Record<Theme, string>;
  /** Built on Mapbox Standard (imports + config, Simple mode is the config form). */
  standard: boolean;
  /**
   * Basemap settings per theme: the map is made as a small style that imports `styles[theme]`
   * with these (as Mapbox Studio does for Standard), instead of a copy of that style.
   */
  config?: Record<Theme, Record<string, string>>;
};

/** Day in the light theme, night in the dark one. */
const lighting = (extra: Record<string, string> = {}): Record<Theme, Record<string, string>> => ({
  light: { ...extra, lightPreset: "day" },
  dark: { ...extra, lightPreset: "night" },
});

const same = (url: string): Record<Theme, string> => ({ light: url, dark: url });

const STANDARD = same("mapbox://styles/mapbox/standard");

export const MAP_TEMPLATES: readonly MapTemplate[] = [
  {
    id: "wadzzo-3d",
    name: "Wadzzo 3D",
    description: "Today's Wadzzo map: Mapbox Standard with Wadzzo colours and textured buildings.",
    styles: {
      light: "mapbox://styles/wadzzo/cmuwc16ut00gz01sd6359b3sw",
      dark: "mapbox://styles/wadzzo/cmuwbonsf00rv01sdcun4fhdu",
    },
    standard: true,
  },
  {
    id: "standard",
    name: "Standard",
    description: "An all-purpose map with 3D buildings and landmarks. Great for 3D and 2D.",
    styles: STANDARD,
    standard: true,
    config: lighting(),
  },
  {
    id: "faded",
    name: "Faded",
    description: "Standard in softer colours, so your pins and drawings stand out.",
    styles: STANDARD,
    standard: true,
    config: lighting({ theme: "faded" }),
  },
  {
    id: "monochrome",
    name: "Monochrome",
    description: "Standard in one calm tone: a quiet backdrop for your own content.",
    styles: STANDARD,
    standard: true,
    config: lighting({ theme: "monochrome" }),
  },
  {
    id: "light",
    name: "Light 2D",
    description: "A quiet grey 2D map that lets pins stand out. Dark theme uses Mapbox Dark.",
    styles: { light: "mapbox://styles/mapbox/light-v11", dark: "mapbox://styles/mapbox/dark-v11" },
    standard: false,
  },
  {
    id: "dark",
    name: "Dark 2D",
    description: "A dark 2D map in both themes.",
    styles: same("mapbox://styles/mapbox/dark-v11"),
    standard: false,
  },
  {
    id: "standard-satellite",
    name: "Satellite",
    description: "Satellite imagery with Standard's roads, labels and lighting.",
    styles: same("mapbox://styles/mapbox/standard-satellite"),
    standard: true,
    config: lighting(),
  },
  {
    id: "streets",
    name: "Streets",
    description: "A complete street map, perfect for adding your own data.",
    styles: same("mapbox://styles/mapbox/streets-v12"),
    standard: false,
  },
  {
    id: "outdoors",
    name: "Outdoors",
    description: "Trails, contours and hill shading.",
    styles: same("mapbox://styles/mapbox/outdoors-v12"),
    standard: false,
  },
  {
    id: "satellite-classic",
    name: "Satellite only",
    description: "Satellite imagery with nothing on top.",
    styles: same("mapbox://styles/mapbox/satellite-v9"),
    standard: false,
  },
  {
    id: "satellite",
    name: "Satellite Streets",
    description: "Satellite imagery with streets and labels.",
    styles: same("mapbox://styles/mapbox/satellite-streets-v12"),
    standard: false,
  },
  {
    id: "navigation-day",
    name: "Navigation Day",
    description: "Made for directions: roads and traffic first, by day.",
    styles: same("mapbox://styles/mapbox/navigation-day-v1"),
    standard: false,
  },
  {
    id: "navigation-night",
    name: "Navigation Night",
    description: "Made for directions: roads and traffic first, by night.",
    styles: same("mapbox://styles/mapbox/navigation-night-v1"),
    standard: false,
  },
  {
    id: "blank",
    name: "Start from scratch",
    description: "Build from the ground up with a blank map.",
    styles: same(""),
    standard: false,
  },
];

type TemplateTile = { id: MapTemplate["id"]; label: string };

/** The "New map" screen's first grid, in Mapbox Studio's order. */
export const GALLERY_TEMPLATES: readonly TemplateTile[] = [
  { id: "standard", label: "Standard" },
  { id: "faded", label: "Faded" },
  { id: "monochrome", label: "Monochrome" },
  { id: "light", label: "Light 2D" },
  { id: "dark", label: "Dark 2D" },
  { id: "standard-satellite", label: "Satellite" },
];

/** Its "Classic styles" screen. */
export const CLASSIC_TEMPLATES: readonly TemplateTile[] = [
  { id: "streets", label: "Streets" },
  { id: "outdoors", label: "Outdoors" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "satellite-classic", label: "Satellite" },
  { id: "satellite", label: "Satellite Streets" },
  { id: "navigation-day", label: "Navigation Day" },
  { id: "navigation-night", label: "Navigation Night" },
];

const GLYPHS = "mapbox://fonts/mapbox/{fontstack}/{range}.pbf";
const SPRITE = "mapbox://sprites/mapbox/streets-v12";
/** Mapbox's street data, so layers can be added to a map that starts with none. */
const streetsSource = () => ({
  type: "vector" as const,
  url: "mapbox://mapbox.mapbox-streets-v8",
});

/**
 * The style of a template we write ourselves (a basemap import with its settings, or a blank
 * map); null when the template's style is downloaded from Mapbox.
 */
export function localTemplateStyle(t: MapTemplate, theme: Theme): StyleSpecification | null {
  const base = {
    version: 8 as const,
    name: t.name,
    sources: { composite: streetsSource() },
    glyphs: GLYPHS,
    sprite: SPRITE,
  };
  if (t.id === "blank")
    return {
      ...base,
      layers: [
        {
          id: "background",
          type: "background",
          paint: { "background-color": theme === "dark" ? "#1b1d20" : "#f5f3ef" },
        },
      ],
    };
  if (!t.config) return null;
  return {
    ...base,
    imports: [{ id: "basemap", url: t.styles[theme], config: { ...t.config[theme] } }],
    layers: [],
  };
}

export const templateById = (id: string) => MAP_TEMPLATES.find((t) => t.id === id);

/** mapbox://styles/{owner}/{id} → the Styles API URL that returns its JSON. */
export function styleApiUrl(mapboxUrl: string, token: string): string {
  const m = /^mapbox:\/\/styles\/([^/]+)\/([^/?]+)$/.exec(mapboxUrl);
  if (!m)
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: `Not a mapbox:// style URL: ${mapboxUrl}`,
    });
  return `https://api.mapbox.com/styles/v1/${m[1]}/${m[2]}?access_token=${encodeURIComponent(token)}`;
}

/** A fresh draft from two fetched (and cleaned) styles. */
export function newMapDoc(template: TemplateId, styles: Record<Theme, StyleSpecification>): MapDoc {
  return { schema: 1, template, styles, drawings: [] };
}
