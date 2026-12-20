import type { db as client } from "@wadzzo/db/server";
import { getPlatformSlug } from "@wadzzo/platform/server";
import {
  defaultSeasonalThemes,
  SEASONAL_THEME_IDS,
  seasonalThemesFromRows,
  type SeasonalThemes,
} from "@wadzzo/utils/seasonal-themes";

/**
 * Seasonal themes (Christmas, Happy New Year) per platform: a super admin switches them on and
 * sets their dates on Admin › Platforms; the sites read them from `/api/seasonal-themes` and the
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

/** Every platform's themes, for the Platforms admin page. */
export async function readAllSeasonalThemes(db: Db): Promise<Record<string, SeasonalThemes>> {
  const [platforms, rows] = await Promise.all([
    db.platform.findMany({ select: { id: true, isRoot: true } }),
    db.seasonalTheme.findMany(),
  ]);
  return Object.fromEntries(
    platforms.map((platform) => [
      platform.id,
      seasonalThemesFromRows(
        rows.filter((row) => row.platformId === platform.id),
        platform.isRoot,
      ),
    ]),
  );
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
