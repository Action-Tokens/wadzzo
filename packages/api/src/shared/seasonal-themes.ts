import type { db as client } from "@wadzzo/db/server";
import { getPlatformSlug } from "@wadzzo/platform/server";
import {
  defaultSeasonalThemes,
  SEASONAL_THEME_IDS,
  seasonalThemesFromRows,
  type SeasonalThemes,
} from "@wadzzo/utils/seasonal-themes";

/**
 * Seasonal themes (Christmas, Happy New Year) per platform: admins switch them on and set their
 * dates on Admin › Holidays (Wadzzo's portal: every platform's, also on Admin › Platforms; a
 * partner platform's portal: its own); the sites read them from `/api/seasonal-themes` and the
 * mobile app from `/api/mobile/v1/seasonal-themes`. Rules and defaults live in
 * @wadzzo/utils/seasonal-themes. A platform with no rows yet shows the default dates, switched on
 * for the root platform (Wadzzo) only, so a sub-platform opts in.
 */

type Db = typeof client;

/** The root platform is the default deployment (PLATFORM_SLUG unset or "wadzzo"). */
const defaultsOnFor = (platformId: string, isRoot?: boolean) => isRoot ?? platformId === "wadzzo";

/** One platform's themes; `isRoot` decides whether themes without a row start switched on. */
export async function readSeasonalThemes(
  db: Db,
  platformId: string,
  isRoot?: boolean,
): Promise<SeasonalThemes> {
  const [rows, platform] = await Promise.all([
    db.seasonalTheme.findMany({ where: { platformId } }),
    isRoot === undefined
      ? db.platform.findUnique({ where: { id: platformId }, select: { isRoot: true } })
      : null,
  ]);
  return seasonalThemesFromRows(rows, defaultsOnFor(platformId, isRoot ?? platform?.isRoot));
}

/**
 * The platforms whose themes this portal's admins may set, with their themes: every platform on
 * Wadzzo's portal (root first), only its own on a partner platform's portal
 * (`canEditPlatformSeasons`).
 */
export async function readEditableSeasonalThemes(
  db: Db,
  portal: { id: string; isRoot: boolean },
): Promise<{ id: string; name: string; isRoot: boolean; themes: SeasonalThemes }[]> {
  const only = portal.isRoot ? undefined : portal.id;
  const [platforms, rows] = await Promise.all([
    db.platform.findMany({
      where: only ? { id: only } : undefined,
      select: { id: true, name: true, isRoot: true },
      orderBy: [{ isRoot: "desc" }, { name: "asc" }],
    }),
    db.seasonalTheme.findMany({ where: only ? { platformId: only } : undefined }),
  ]);
  return platforms.map((platform) => ({
    ...platform,
    themes: seasonalThemesFromRows(
      rows.filter((row) => row.platformId === platform.id),
      platform.isRoot,
    ),
  }));
}

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** Saves both of a platform's themes. */
export async function saveSeasonalThemes(db: Db, platformId: string, input: SeasonalThemes) {
  await db.$transaction(
    SEASONAL_THEME_IDS.map((theme) => {
      const data = {
        enabled: input[theme].enabled,
        startsOn: day(input[theme].startsOn),
        endsOn: day(input[theme].endsOn),
      };
      return db.seasonalTheme.upsert({
        where: { platformId_theme: { platformId, theme } },
        create: { platformId, theme, ...data },
        update: data,
      });
    }),
  );
}

/**
 * This deployment's themes, never failing: while the table is missing or the database is down
 * the defaults show, so a page never breaks over its decorations.
 */
export async function currentSeasonalThemes(db: Db): Promise<SeasonalThemes> {
  const platformId = getPlatformSlug();
  try {
    return await readSeasonalThemes(db, platformId);
  } catch {
    return defaultSeasonalThemes(defaultsOnFor(platformId));
  }
}

/** GET /api/seasonal-themes for every Wadzzo site: public, cached for a minute at the edge. */
export async function seasonalThemesResponse(db: Db): Promise<Response> {
  return Response.json(await currentSeasonalThemes(db), {
    headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=600" },
  });
}
