/**
 * What each Mapbox Standard (and Standard Satellite) basemap option accepts, from the styles'
 * own `schema` (read 2026-11-29). Mapbox silently ignores a wrong value, so the AI helper's
 * values are checked against this table. `theme: "custom"` (needs an image) and the hidden
 * interaction colours aren't offered.
 */
export type ConfigSpec =
  | { type: "color" }
  | { type: "boolean" }
  | { type: "number"; min: number; max: number }
  | { type: "enum"; values: readonly string[] }
  | { type: "text" };

const color: ConfigSpec = { type: "color" };
const bool: ConfigSpec = { type: "boolean" };
const text: ConfigSpec = { type: "text" };
const range = (min: number, max: number): ConfigSpec => ({ type: "number", min, max });
const oneOf = (...values: string[]): ConfigSpec => ({ type: "enum", values });

export const STANDARD_OPTION_SPECS: Readonly<Record<string, ConfigSpec>> = {
  backgroundPointOfInterestLabels: oneOf("circle", "none"),
  colorAdminBoundaries: color,
  colorBuildings: color,
  colorCommercial: color,
  colorEducation: color,
  colorGreenspace: color,
  colorHdRoads: color,
  colorIndustrial: color,
  colorLand: color,
  colorMedical: color,
  colorMix3dLandmarks: range(0, 1),
  colorModePointOfInterestLabels: oneOf("default", "single"),
  colorMotorways: color,
  colorPlaceLabels: color,
  colorPointOfInterestLabels: color,
  colorRoadLabels: color,
  colorRoads: color,
  colorTrunks: color,
  colorWater: color,
  densityPointOfInterestLabels: range(1, 5),
  font: text,
  fuelingStationModePointOfInterestLabels: oneOf("default", "fuel", "electric", "none"),
  lightPreset: oneOf("dawn", "day", "dusk", "night"),
  roadsBrightness: range(0, 1),
  show3dBuildings: bool,
  show3dFacades: bool,
  show3dLandmarks: bool,
  show3dObjects: bool,
  show3dTrees: bool,
  showAdminBoundaries: bool,
  showHdRoads: bool,
  showIndoor: bool,
  showIndoorLabels: bool,
  showLandmarkIconLabels: bool,
  showLandmarkIcons: bool,
  showPedestrianRoads: bool,
  showPlaceLabels: bool,
  showPointOfInterestLabels: bool,
  showRoadLabels: bool,
  showRoadsAndTransit: bool,
  showTransitLabels: bool,
  theme: oneOf("default", "faded", "monochrome"),
};

/** In words, for the model and for the reason an edit was left out. */
export function describeConfigSpec(spec: ConfigSpec): string {
  switch (spec.type) {
    case "color":
      return 'a colour string such as "#1e3a8a"';
    case "boolean":
      return "true or false";
    case "number":
      return `one number from ${spec.min} to ${spec.max}`;
    case "enum":
      return `one of ${spec.values.map((v) => `"${v}"`).join(", ")}`;
    case "text":
      return "a text";
  }
}

const COLOR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?\([\d\s.,%+-]+\)|[a-z]+)$/i;

/**
 * The value as the option takes it: small slips are put right ("true" → true, "0.5" → 0.5, a
 * number outside the range is held to it); anything else comes back as a reason.
 */
export function toConfigValue(
  key: string,
  value: unknown,
): { value: string | number | boolean } | { reason: string } {
  const spec = STANDARD_OPTION_SPECS[key];
  if (!spec) return { reason: `The basemap has no option ${key}` };
  const wrong = {
    reason: `${key} must be ${describeConfigSpec(spec)} (a single value, not an expression)`,
  };
  switch (spec.type) {
    case "boolean":
      if (value === true || value === "true") return { value: true };
      if (value === false || value === "false") return { value: false };
      return wrong;
    case "number": {
      const n = typeof value === "string" && value.trim() ? Number(value) : value;
      if (typeof n !== "number" || !Number.isFinite(n)) return wrong;
      return { value: Math.min(spec.max, Math.max(spec.min, n)) };
    }
    case "enum": {
      const found = spec.values.find((v) => v.toLowerCase() === String(value).trim().toLowerCase());
      return found ? { value: found } : wrong;
    }
    case "color":
      return typeof value === "string" && COLOR.test(value.trim())
        ? { value: value.trim() }
        : wrong;
    case "text":
      return typeof value === "string" && value.trim() ? { value } : wrong;
  }
}
