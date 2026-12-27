/**
 * Which boxes sit on which step of the pin and hotspot map panels, so Next checks only the step
 * that is open (docs/superpowers/specs/2026-12-23-step-panels-design.md). The step ids are the
 * panels' `cardTabs`. A test keeps these lists in step with the forms' schemas.
 */
export type StepId = "details" | "look" | "collect" | "schedule";
export type StepFields = Record<StepId, readonly string[]>;

export const PIN_STEP_FIELDS = {
  // Where the pin goes comes from a click on the map (the note at the top of Details).
  details: ["lat", "lng", "title", "description", "url", "tags"],
  look: ["image"],
  collect: [
    "autoCollect",
    "collectGame",
    "radius",
    "pinCollectionLimit",
    "pinNumber",
    "token",
    "tokenAmount",
    "tier",
    "multiPin",
  ],
  schedule: ["startDate", "endDate"],
} as const satisfies StepFields;

export const EDIT_PIN_STEP_FIELDS = {
  details: ["lat", "lng", "title", "description", "url"],
  look: ["image", "look"],
  collect: ["autoCollect", "collectGame", "multiPin", "pinRemainingLimit"],
  schedule: ["startDate", "endDate"],
} as const satisfies StepFields;

export const HOTSPOT_STEP_FIELDS = {
  details: ["title", "description", "url"],
  look: ["image", "look"],
  collect: [
    "autoCollect",
    "collectGame",
    "pinNumber",
    "pinCollectionLimit",
    "token",
    "tokenAmount",
    "tier",
    "multiPin",
  ],
  schedule: ["dropEveryDays", "pinDurationDays", "hotspotStartDate", "hotspotEndDate"],
} as const satisfies StepFields;

export const EDIT_HOTSPOT_STEP_FIELDS = {
  details: ["title", "description", "url"],
  look: ["image"],
  collect: ["autoCollect", "collectGame", "limit", "multiPin"],
  schedule: ["dropEveryDays", "pinDurationDays", "hotspotStartDate", "hotspotEndDate", "scope"],
} as const satisfies StepFields;

/**
 * Fields the user never fills in on a step: set by the panel itself (the layer picked on the map,
 * the pin type, the pin being edited, the area drawn before the hotspot form opens).
 */
export const NOT_ON_A_STEP = {
  newPin: ["type", "layerId"],
  editPin: ["pinId", "type", "layerId"],
  newHotspot: ["type", "layerId", "hotspotShape", "geoJson"],
  editHotspot: ["type", "layerId"],
} as const;
