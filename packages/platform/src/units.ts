import { platformBranding } from "./branding";

/**
 * Distances shown to people, in the platform's units. Everything is stored and
 * computed in metres; only the label changes. Wadzzo reads metres and
 * kilometres, Clinton County (US) feet and miles.
 */
export type DistanceUnits = "metric" | "imperial";

export const METRES_PER_FOOT = 0.3048;
export const METRES_PER_MILE = 1609.344;
const SQ_METRES_PER_ACRE = 4046.8564224;
const SQ_METRES_PER_SQ_MILE = METRES_PER_MILE * METRES_PER_MILE;

/** Below a tenth of a mile (528 ft) US readers expect feet, as road signs and map apps do. */
const FEET_UNTIL_METRES = METRES_PER_MILE / 10;

/**
 * Each person picks their units (Profile in the AR app, the account menu in the portal). The
 * choice is a cookie on the parent domain, like the shared theme (`@wadzzo/ui/lib/shared-theme`),
 * so the AR app and the portal follow one choice. Without one, the platform's default applies.
 * Not httpOnly on purpose: page code reads and writes it.
 */
export const UNITS_COOKIE = "wadzzo-units";

/** The platform's default, used until a person picks (and on the server, which can't see the choice). */
export const defaultUnits = (): DistanceUnits => platformBranding.units;

export const isDistanceUnits = (v: unknown): v is DistanceUnits =>
  v === "metric" || v === "imperial";

/** The browser's `document` and `location`, typed here because this package also builds for Node. */
const browser = () =>
  globalThis as unknown as {
    document?: { cookie: string };
    location?: { protocol: string; hostname: string };
  };

/** The person's choice from the cookie, or null when they haven't picked (or off the browser). */
export function readUnitsChoice(): DistanceUnits | null {
  const doc = browser().document;
  if (!doc) return null;
  const match = new RegExp(`(?:^|;\\s*)${UNITS_COOKIE}=([^;]*)`).exec(doc.cookie);
  return match && isDistanceUnits(match[1]) ? match[1] : null;
}

/** The units to show: the person's choice, else the platform's default. */
export const units = (): DistanceUnits => readUnitsChoice() ?? defaultUnits();

/** `brand.wadzzo.com` → `.wadzzo.com`; none for localhost or an IP. */
function parentDomain(host: string): string | null {
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":")) return null;
  return `.${host.split(".").slice(-2).join(".")}`;
}

/** Saves the person's choice for every Wadzzo site in this browser. */
export function saveUnitsChoice(choice: DistanceUnits) {
  const { document: doc, location: loc } = browser();
  if (!doc || !loc) return;
  const base = `${UNITS_COOKIE}=${choice}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax${
    loc.protocol === "https:" ? "; secure" : ""
  }`;
  const domain = parentDomain(loc.hostname);
  if (domain) {
    doc.cookie = `${base}; domain=${domain}`;
    // Refused for a public-suffix domain (`.vercel.app` previews): fall back to this host.
    if (readUnitsChoice() === choice) return;
  }
  doc.cookie = base;
}

export interface DistanceOptions {
  units?: DistanceUnits;
  /**
   * `whole` (default): "120 m" / "1.4 km", "350 ft" / "1.4 mi".
   * `nav`: rounded the way a driver reads it, "150 m" / "1.2 km", "500 ft" / "1.2 mi".
   * `fine`: two decimals on the large unit, "1.25 km" / "1.25 mi".
   */
  style?: "whole" | "nav" | "fine";
}

/** A distance in metres as text, in the platform's units: "120 m", "1.4 km" or "350 ft", "1.4 mi". */
export function formatDistance(meters: number, opts: DistanceOptions = {}): string {
  if (!Number.isFinite(meters)) return "—";
  const u = opts.units ?? units();
  const style = opts.style ?? "whole";
  const big = u === "imperial" ? METRES_PER_MILE : 1000;
  const bigUnit = u === "imperial" ? "mi" : "km";
  const smallUnit = u === "imperial" ? "ft" : "m";
  const smallLimit = u === "imperial" ? FEET_UNTIL_METRES : 1000;

  if (meters >= smallLimit) {
    const n = meters / big;
    const digits = style === "fine" ? 2 : style === "nav" && n >= 10 ? 0 : 1;
    return `${n.toFixed(digits)} ${bigUnit}`;
  }
  const n = u === "imperial" ? meters / METRES_PER_FOOT : meters;
  if (style === "nav") {
    if (u === "imperial") return `${Math.max(10, Math.round(n / 10) * 10)} ft`;
    if (n >= 100) return `${Math.round(n / 50) * 50} m`;
    return `${Math.max(5, Math.round(n / 5) * 5)} m`;
  }
  return `${Math.round(n)} ${smallUnit}`;
}

/** An area in square metres: "1,200 m²", "3.1 ha", "2.4 km²" or "9,000 sq ft", "2.5 acres", "1.2 sq mi". */
export function formatArea(m2: number, opts: { units?: DistanceUnits } = {}): string {
  if (!Number.isFinite(m2)) return "—";
  if ((opts.units ?? units()) === "imperial") {
    if (m2 >= SQ_METRES_PER_SQ_MILE)
      return `${(m2 / SQ_METRES_PER_SQ_MILE).toFixed(m2 >= 10 * SQ_METRES_PER_SQ_MILE ? 0 : 1)} sq mi`;
    if (m2 >= SQ_METRES_PER_ACRE) return `${(m2 / SQ_METRES_PER_ACRE).toFixed(1)} acres`;
    return `${Math.round(m2 / (METRES_PER_FOOT * METRES_PER_FOOT)).toLocaleString()} sq ft`;
  }
  if (m2 >= 1_000_000) return `${(m2 / 1_000_000).toFixed(m2 >= 10_000_000 ? 0 : 1)} km²`;
  if (m2 >= 10_000) return `${(m2 / 10_000).toFixed(1)} ha`;
  return `${Math.round(m2).toLocaleString()} m²`;
}

/** A speed in metres per second: "12 km/h" or "7 mph". */
export function formatSpeed(metresPerSecond: number, opts: { units?: DistanceUnits } = {}) {
  const imperial = (opts.units ?? units()) === "imperial";
  const value = Math.round((metresPerSecond * 3600) / (imperial ? METRES_PER_MILE : 1000));
  return { value, unit: imperial ? "mph" : "km/h" };
}

/** The unit a short-length input is typed in: metres, or feet. */
export const shortUnit = (opts: { units?: DistanceUnits } = {}) =>
  (opts.units ?? units()) === "imperial" ? "ft" : "m";

/** Metres to the short input unit (metres or feet), unrounded. */
export const metresToShort = (m: number, opts: { units?: DistanceUnits } = {}) =>
  (opts.units ?? units()) === "imperial" ? m / METRES_PER_FOOT : m;

/** The short input unit (metres or feet) back to metres. */
export const shortToMetres = (v: number, opts: { units?: DistanceUnits } = {}) =>
  (opts.units ?? units()) === "imperial" ? v * METRES_PER_FOOT : v;
