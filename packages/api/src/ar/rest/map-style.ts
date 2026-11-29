import type { Db } from "@wadzzo/db";
import { db } from "@wadzzo/db/server";
import { withoutCamera, type BuiltMap } from "@wadzzo/map-style";
import { getCurrentPlatform, isInPlatformScope, type ScopePlatform } from "@wadzzo/platform/server";

/**
 * GET /api/maps/:id/style/:theme?v=<publishedVersion> (docs/map-editor §6.2): a published custom
 * map's Mapbox style. Mounted in both apps (apps/ar and apps/brand) so each loads it from its
 * own origin; mobile can later hand it to @rnmapbox as `styleJSON`.
 *
 * - 404 unless the map is published, in this deployment's scope, and its platform is active.
 * - With `v` equal to the published version the response is immutable for a year; otherwise
 *   (no `v`, or an old one) it's cached for a minute.
 * - CORS: our platforms' own web and brand origins only.
 */

type Params = { params: Promise<{ id: string; theme: string }> };

export async function readMapStyle(
  database: Pick<Db, "customMap">,
  platform: ScopePlatform,
  id: string,
  theme: string,
) {
  if (theme !== "light" && theme !== "dark") return null;
  const map = await database.customMap.findUnique({
    where: { id },
    select: {
      platformId: true,
      published: true,
      publishedVersion: true,
      platform: { select: { active: true } },
    },
  });
  if (!map?.published || !map.platform.active || !isInPlatformScope({ platform }, map.platformId))
    return null;
  const built = map.published as unknown as BuiltMap;
  // Maps published before styles were built without a camera still carry the template's.
  return { style: withoutCamera(built[theme]), version: map.publishedVersion };
}

let originsCache: { at: number; origins: Set<string> } | undefined;

/** The web and brand origins of every active platform (cached for 5 minutes). */
async function allowedOrigins(): Promise<Set<string>> {
  if (originsCache && Date.now() - originsCache.at < 5 * 60_000) return originsCache.origins;
  const platforms = await db.platform.findMany({
    where: { active: true },
    select: { webUrl: true, brandUrl: true },
  });
  const origins = new Set<string>();
  for (const p of platforms)
    for (const url of [p.webUrl, p.brandUrl]) {
      try {
        origins.add(new URL(url).origin);
      } catch {
        // A bad URL in the Platform row just isn't allowed.
      }
    }
  originsCache = { at: Date.now(), origins };
  return origins;
}

async function corsHeaders(req: Request): Promise<Record<string, string>> {
  const origin = req.headers.get("origin");
  if (!origin || !(await allowedOrigins()).has(origin)) return {};
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
}

export async function GET(req: Request, ctx: Params) {
  const { id, theme } = await ctx.params;
  const platform = await getCurrentPlatform();
  const found = await readMapStyle(db, platform, id, theme);
  const cors = await corsHeaders(req);
  if (!found)
    return new Response(
      JSON.stringify({ error: { code: "RESOURCE_NOT_FOUND", message: "Map not found" } }),
      {
        status: 404,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=30",
          ...cors,
        },
      },
    );

  const v = new URL(req.url).searchParams.get("v");
  const etag = `"${id}-${found.version}-${theme}"`;
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control":
      v === String(found.version)
        ? "public, max-age=31536000, immutable"
        : "public, max-age=60, s-maxage=60",
    ETag: etag,
    ...cors,
  };
  if (req.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers });
  return new Response(JSON.stringify(found.style), { headers });
}

export async function OPTIONS(req: Request) {
  return new Response(null, {
    status: 204,
    headers: { ...(await corsHeaders(req)), "Access-Control-Allow-Methods": "GET, OPTIONS" },
  });
}
