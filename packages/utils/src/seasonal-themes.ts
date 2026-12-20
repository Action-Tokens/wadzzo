/**
 * ── Seasonal themes ────────────────────────────────────────────────────────
 *
 * The holiday decorations an admin can switch on for a platform: Christmas (snow, lights, Santa)
 * and Happy New Year (fireworks and a greeting). Each has a switch and the dates it shows between;
 * the sites read them from `/api/seasonal-themes` and decide on the visitor's own calendar day.
 * Where the two overlap (31 December to 6 January by default) the New Year theme shows.
 *
 * Plain data and pure functions, shared by the server (admin, the public route) and the browser.
 */

export const SEASONAL_THEME_IDS = ["christmas", "newYear"] as const;
export type SeasonalThemeId = (typeof SEASONAL_THEME_IDS)[number];

/** A theme's switch and its first and last day, both shown, as YYYY-MM-DD. */
export type SeasonalThemeSetting = { enabled: boolean; startsOn: string; endsOn: string };
export type SeasonalThemes = Record<SeasonalThemeId, SeasonalThemeSetting>;

export const SEASONAL_THEME_LABELS: Record<SeasonalThemeId, string> = {
  christmas: "Christmas",
  newYear: "Happy New Year",
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const isSeasonalThemeId = (value: unknown): value is SeasonalThemeId =>
  typeof value === "string" && (SEASONAL_THEME_IDS as readonly string[]).includes(value);

/** A calendar day as YYYY-MM-DD, by the clock of whoever runs this (the visitor in a browser). */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The usual dates for the coming (or current) holiday season: Christmas from 1 December to
 * 6 January, New Year from 31 December to 7 January. In the first week of January that is the
 * season that started last December.
 */
export function defaultSeasonalThemes(enabled: boolean, now: Date = new Date()): SeasonalThemes {
  const december =
    now.getMonth() === 0 && now.getDate() <= 7 ? now.getFullYear() - 1 : now.getFullYear();
  return {
    christmas: { enabled, startsOn: `${december}-12-01`, endsOn: `${december + 1}-01-06` },
    newYear: { enabled, startsOn: `${december}-12-31`, endsOn: `${december + 1}-01-07` },
  };
}

/** A saved row as the database returns it: dates are Date at midnight UTC (a `@db.Date`). */
export type SeasonalThemeRow = {
  theme: string;
  enabled: boolean;
  startsOn: Date | string;
  endsOn: Date | string;
};

const dayOf = (value: Date | string) =>
  typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);

/**
 * The saved rows as the full set: a theme with no row yet has its defaults (`defaultsOn` says
 * whether those are switched on).
 */
export function seasonalThemesFromRows(
  rows: readonly SeasonalThemeRow[],
  defaultsOn: boolean,
  now: Date = new Date(),
): SeasonalThemes {
  const themes = defaultSeasonalThemes(defaultsOn, now);
  for (const row of rows) {
    if (!isSeasonalThemeId(row.theme)) continue;
    const startsOn = dayOf(row.startsOn);
    const endsOn = dayOf(row.endsOn);
    if (!DAY.test(startsOn) || !DAY.test(endsOn)) continue;
    themes[row.theme] = { enabled: row.enabled, startsOn, endsOn };
  }
  return themes;
}

/** Whether a theme's dates are valid days with the end on or after the start. */
export function validSeasonalThemeDates(setting: SeasonalThemeSetting): boolean {
  return (
    DAY.test(setting.startsOn) && DAY.test(setting.endsOn) && setting.startsOn <= setting.endsOn
  );
}

/** Whether a theme is switched on and today falls within its dates. */
export function isSeasonalThemeLive(
  setting: SeasonalThemeSetting,
  now: Date = new Date(),
): boolean {
  const today = localDay(now);
  return setting.enabled && setting.startsOn <= today && today <= setting.endsOn;
}

/** The theme to show today, if any. The New Year theme wins where the two overlap. */
export function activeSeasonalTheme(
  themes: SeasonalThemes | null | undefined,
  now: Date = new Date(),
): SeasonalThemeId | null {
  if (!themes) return null;
  if (isSeasonalThemeLive(themes.newYear, now)) return "newYear";
  if (isSeasonalThemeLive(themes.christmas, now)) return "christmas";
  return null;
}

/** The year the New Year theme greets: the year its last day falls in ("Happy New Year 2027"). */
export function newYearGreetingYear(themes: SeasonalThemes): number {
  return Number(themes.newYear.endsOn.slice(0, 4));
}

/**
 * Reads untrusted JSON (the public route's answer) as SeasonalThemes, or null when it isn't one.
 */
export function parseSeasonalThemes(value: unknown): SeasonalThemes | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const out: Partial<SeasonalThemes> = {};
  for (const id of SEASONAL_THEME_IDS) {
    const item = record[id] as Record<string, unknown> | undefined;
    if (
      !item ||
      typeof item.enabled !== "boolean" ||
      typeof item.startsOn !== "string" ||
      typeof item.endsOn !== "string" ||
      !DAY.test(item.startsOn) ||
      !DAY.test(item.endsOn)
    ) {
      return null;
    }
    out[id] = { enabled: item.enabled, startsOn: item.startsOn, endsOn: item.endsOn };
  }
  return out as SeasonalThemes;
}
