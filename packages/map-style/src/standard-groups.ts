/**
 * Friendly sections for the Mapbox Standard config form (docs/map-editor §8.3). Names checked
 * against the schema mapbox-gl 3.32 reports for mapbox://styles/mapbox/standard (2026-11-28).
 * Options the schema has but this table doesn't go to "More"; options listed here that the
 * schema lacks are skipped.
 */

export type StandardOption = {
  type?: string;
  default?: unknown;
  values?: readonly unknown[];
  minValue?: number;
  maxValue?: number;
  stepValue?: number;
};
export type StandardSchema = Record<string, StandardOption>;

export type StandardGroup = { id: string; title: string; keys: readonly string[] };

export const STANDARD_GROUPS: readonly StandardGroup[] = [
  { id: "light", title: "Light", keys: ["lightPreset"] },
  {
    id: "colours",
    title: "Colours",
    keys: [
      "theme",
      "colorLand",
      "colorWater",
      "colorGreenspace",
      "colorBuildings",
      "colorRoads",
      "colorMotorways",
      "colorTrunks",
      "roadsBrightness",
      "colorCommercial",
      "colorEducation",
      "colorMedical",
      "colorIndustrial",
      "colorAdminBoundaries",
    ],
  },
  {
    id: "labels",
    title: "Labels",
    keys: [
      "showPlaceLabels",
      "colorPlaceLabels",
      "showRoadLabels",
      "colorRoadLabels",
      "showPointOfInterestLabels",
      "densityPointOfInterestLabels",
      "colorModePointOfInterestLabels",
      "colorPointOfInterestLabels",
      "backgroundPointOfInterestLabels",
      "showTransitLabels",
      "showLandmarkIcons",
      "showLandmarkIconLabels",
      "font",
    ],
  },
  {
    id: "3d",
    title: "3D",
    keys: [
      "show3dObjects",
      "show3dBuildings",
      "show3dFacades",
      "show3dTrees",
      "show3dLandmarks",
      "colorMix3dLandmarks",
    ],
  },
  {
    id: "roads",
    title: "Roads & places",
    keys: [
      "showPedestrianRoads",
      "showHdRoads",
      "colorHdRoads",
      "showAdminBoundaries",
      "showIndoor",
      "showIndoorLabels",
    ],
  },
];

/** Options that aren't for people to edit (data blobs, interaction colours). */
export const HIDDEN_STANDARD_KEYS: ReadonlySet<string> = new Set([
  "theme-data",
  "colorPlaceLabelHighlight",
  "colorPlaceLabelSelect",
  "colorBuildingHighlight",
  "colorBuildingSelect",
  "colorIndoorLabelHighlight",
  "colorIndoorLabelSelect",
]);

const LABELS: Record<string, string> = {
  lightPreset: "Time of day",
  theme: "Colour theme",
  colorLand: "Land",
  colorWater: "Water",
  colorGreenspace: "Parks",
  colorBuildings: "Buildings",
  colorRoads: "Roads",
  colorMotorways: "Motorways",
  colorTrunks: "Main roads",
  roadsBrightness: "Road brightness",
  colorCommercial: "Commercial areas",
  colorEducation: "Schools",
  colorMedical: "Hospitals",
  colorIndustrial: "Industrial areas",
  colorAdminBoundaries: "Boundaries",
  showPlaceLabels: "Place names",
  colorPlaceLabels: "Place name colour",
  showRoadLabels: "Road names",
  colorRoadLabels: "Road name colour",
  showPointOfInterestLabels: "Points of interest",
  densityPointOfInterestLabels: "How many points of interest",
  colorModePointOfInterestLabels: "Point of interest colours",
  colorPointOfInterestLabels: "Point of interest colour",
  backgroundPointOfInterestLabels: "Icon background",
  fuelingStationModePointOfInterestLabels: "Fuel stations",
  showTransitLabels: "Transit stops",
  showLandmarkIcons: "Landmark icons",
  showLandmarkIconLabels: "Landmark names",
  font: "Font",
  show3dObjects: "3D objects",
  show3dBuildings: "3D buildings",
  show3dFacades: "Building facades",
  show3dTrees: "3D trees",
  show3dLandmarks: "3D landmarks",
  colorMix3dLandmarks: "Tint landmarks",
  showPedestrianRoads: "Footpaths",
  showHdRoads: "Detailed roads",
  colorHdRoads: "Detailed road colour",
  showAdminBoundaries: "Boundaries",
  showIndoor: "Indoor maps",
  showIndoorLabels: "Indoor labels",
};

/** "showPointOfInterestLabels" → the table's label, or "Show point of interest labels". */
export function standardLabel(key: string): string {
  const known = LABELS[key];
  if (known) return known;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type StandardControl =
  | { kind: "color" }
  | { kind: "boolean" }
  | { kind: "enum"; values: readonly string[] }
  | { kind: "number"; min: number; max: number; step: number }
  | { kind: "string" };

/** The control an option gets, from its schema entry. */
export function standardControl(key: string, option: StandardOption): StandardControl {
  if (option.values?.length) return { kind: "enum", values: option.values.map(String) };
  if (option.type === "color" || (option.type === undefined && key.startsWith("color")))
    return { kind: "color" };
  if (option.type === "boolean" || typeof option.default === "boolean") return { kind: "boolean" };
  if (option.type === "number" || typeof option.default === "number") {
    // Brightness-style options without bounds are 0–1.
    return {
      kind: "number",
      min: option.minValue ?? 0,
      max: option.maxValue ?? 1,
      step: option.stepValue ?? ((option.maxValue ?? 1) - (option.minValue ?? 0) > 10 ? 1 : 0.05),
    };
  }
  return { kind: "string" };
}

/** The schema's editable options sorted into the groups, plus "More" for the rest. */
export function groupStandardSchema(
  schema: StandardSchema,
): { id: string; title: string; keys: string[] }[] {
  const seen = new Set<string>();
  const groups = STANDARD_GROUPS.map((g) => {
    const keys = g.keys.filter((k) => k in schema && !HIDDEN_STANDARD_KEYS.has(k));
    keys.forEach((k) => seen.add(k));
    return { id: g.id, title: g.title, keys };
  }).filter((g) => g.keys.length);
  const more = Object.keys(schema).filter((k) => !seen.has(k) && !HIDDEN_STANDARD_KEYS.has(k));
  if (more.length) groups.push({ id: "more", title: "More", keys: more });
  return groups;
}

/**
 * The basemap's parts as Mapbox Studio lists them in its layer list, top to bottom, with the
 * slot that sits just above each (where your own layers go). A click on one shows its options.
 */
export type StandardComponent = {
  id: string;
  title: string;
  /** Lucide-ish icon name for the list. */
  icon: "labels" | "landmark" | "transit" | "poi" | "buildings" | "boundaries" | "roads" | "land";
  keys: readonly string[];
  /** The slot drawn just above this part, if any. */
  slotAbove?: "top" | "middle" | "bottom";
};

export const STANDARD_COMPONENTS: readonly StandardComponent[] = [
  {
    id: "place-labels",
    title: "Place labels",
    icon: "labels",
    slotAbove: "top",
    keys: ["showPlaceLabels", "colorPlaceLabels", "font"],
  },
  {
    id: "landmark-icons",
    title: "Landmark icons",
    icon: "landmark",
    keys: ["showLandmarkIcons", "showLandmarkIconLabels"],
  },
  { id: "transit-labels", title: "Transit labels", icon: "transit", keys: ["showTransitLabels"] },
  {
    id: "points-of-interest",
    title: "Points of interest",
    icon: "poi",
    keys: [
      "showPointOfInterestLabels",
      "densityPointOfInterestLabels",
      "colorModePointOfInterestLabels",
      "colorPointOfInterestLabels",
      "backgroundPointOfInterestLabels",
      "fuelingStationModePointOfInterestLabels",
    ],
  },
  {
    id: "road-labels",
    title: "Road network labels",
    icon: "roads",
    keys: ["showRoadLabels", "colorRoadLabels"],
  },
  {
    id: "buildings",
    title: "Buildings & models",
    icon: "buildings",
    keys: [
      "colorBuildings",
      "show3dObjects",
      "show3dBuildings",
      "show3dFacades",
      "show3dTrees",
      "show3dLandmarks",
      "colorMix3dLandmarks",
      "showIndoor",
      "showIndoorLabels",
    ],
  },
  {
    id: "boundaries",
    title: "Administrative boundaries",
    icon: "boundaries",
    slotAbove: "middle",
    keys: ["showAdminBoundaries", "colorAdminBoundaries"],
  },
  {
    id: "roads",
    title: "Road network",
    icon: "roads",
    keys: [
      "colorRoads",
      "colorMotorways",
      "colorTrunks",
      "roadsBrightness",
      "showPedestrianRoads",
      "showHdRoads",
      "colorHdRoads",
    ],
  },
  {
    id: "land-water",
    title: "Land & water",
    icon: "land",
    slotAbove: "bottom",
    keys: [
      "colorLand",
      "colorWater",
      "colorGreenspace",
      "colorCommercial",
      "colorEducation",
      "colorMedical",
      "colorIndustrial",
    ],
  },
];

/** The keys a component shows that this basemap has (none: it isn't listed). */
export const componentKeys = (c: StandardComponent, schema: StandardSchema) =>
  c.keys.filter((k) => k in schema && !HIDDEN_STANDARD_KEYS.has(k));
