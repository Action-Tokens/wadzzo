/**
 * What kind of pin it is (docs/superpowers/specs/2026-12-07-pin-type-landmark-design.md).
 * Brands pick General (`OTHER`) or Event; Landmark is a tick: a permanent place whose end date
 * is 100 years after it starts, shown as "No expiry date". Bounty, Experience and Launch stay
 * in the enum for pins that already have them.
 */

/** A landmark's end date is this many years after it starts. */
export const LANDMARK_YEARS = 100;
/** An end date at least this many years away reads "No expiry date". */
export const NO_EXPIRY_YEARS = 50;

const addYears = (d: Date, years: number) => {
  const out = new Date(d);
  out.setFullYear(out.getFullYear() + years);
  return out;
};

/** A landmark's end: the same moment, 100 calendar years after it starts. */
export const landmarkEnd = (start: Date) => addYears(start, LANDMARK_YEARS);

/** The end a pin goes back to when Landmark is unticked: a day after it starts. */
export const dayAfter = (start: Date) => new Date(start.getTime() + 24 * 60 * 60 * 1000);

/** Whether an end date is far enough away to show as "No expiry date". */
export function hasNoExpiry(end: Date | string | null | undefined, now = new Date()): boolean {
  if (end == null) return false;
  const t = new Date(end).getTime();
  return Number.isFinite(t) && t >= addYears(now, NO_EXPIRY_YEARS).getTime();
}

export const isLandmark = (t?: string | null) => t === "LANDMARK";

/** The pin type as brands read it: `OTHER` is "General". */
export const pinTypeLabel = (t: string) =>
  t === "OTHER" ? "General" : t.charAt(0) + t.slice(1).toLowerCase();

/** The types the picker offers: General and Event, plus an older type the pin already has. */
export function pinKindChoices(current?: string | null): string[] {
  const base = ["OTHER", "EVENT"];
  return current && !base.includes(current) && current !== "LANDMARK" ? [...base, current] : base;
}
