import { create } from "zustand";
import { persist } from "zustand/middleware";

import { persistStorage } from "~/lib/storage";

/**
 * ── Distance units ─────────────────────────────────────────────────────────
 *
 * Each person picks feet & miles (the default) or meters & km in Profile → Appearance, like the
 * web apps (`@wadzzo/platform/units`). One choice per device. Everything is stored and computed
 * in metres; only the label changes.
 */
export type DistanceUnits = "imperial" | "metric";

export const METRES_PER_FOOT = 0.3048;
export const METRES_PER_MILE = 1609.344;

interface UnitsState {
  units: DistanceUnits;
  setUnits: (u: DistanceUnits) => void;
}

export const useUnitsPreference = create<UnitsState>()(
  persist(
    (set) => ({
      units: "imperial",
      setUnits: (units) => set({ units }),
    }),
    { name: "wadzzo-units", storage: persistStorage },
  ),
);

/**
 * The chosen units, as a hook: a component that shows distances calls it so it redraws when
 * the choice changes (the formatters below read the same value).
 */
export const useDistanceUnits = () => useUnitsPreference((s) => s.units);

const current = () => useUnitsPreference.getState().units;

/** Mapbox `voice_units` for spoken directions. */
export const voiceUnits = () => current();

/** Below a tenth of a mile (528 ft) US readers expect feet, as road signs and map apps do. */
const FEET_UNTIL_METRES = METRES_PER_MILE / 10;

/**
 * A distance in metres as text: "350 ft", "1.4 mi" or "120 m", "1.4 km".
 * `nav` rounds it the way a driver reads it: "500 ft", "1.2 mi" or "150 m", "1.2 km".
 */
export function formatDistance(
  meters: number,
  opts: { style?: "whole" | "nav"; units?: DistanceUnits } = {},
): string {
  if (!Number.isFinite(meters)) return "—";
  const nav = opts.style === "nav";
  if ((opts.units ?? current()) === "metric") {
    if (meters >= 1000) return `${(meters / 1000).toFixed(nav && meters >= 10_000 ? 0 : 1)} km`;
    if (!nav) return `${Math.round(meters)} m`;
    if (meters >= 100) return `${Math.round(meters / 50) * 50} m`;
    return `${Math.max(5, Math.round(meters / 5) * 5)} m`;
  }
  if (meters >= FEET_UNTIL_METRES) {
    const miles = meters / METRES_PER_MILE;
    return `${miles.toFixed(nav && miles >= 10 ? 0 : 1)} mi`;
  }
  const feet = meters / METRES_PER_FOOT;
  if (nav) return `${Math.max(10, Math.round(feet / 10) * 10)} ft`;
  return `${Math.round(feet)} ft`;
}

/** A speed in metres per second: "22 mph" or "36 km/h". */
export function formatSpeed(metresPerSecond: number) {
  const imperial = current() === "imperial";
  return {
    value: Math.round((metresPerSecond * 3600) / (imperial ? METRES_PER_MILE : 1000)),
    unit: imperial ? "mph" : "km/h",
  };
}
