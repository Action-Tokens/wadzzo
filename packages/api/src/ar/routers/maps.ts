import { z } from "zod";

import type { Db, Prisma } from "@wadzzo/db";
import { templateSupports3d } from "@wadzzo/map-style";
import { platformScope, type ScopePlatform } from "@wadzzo/platform/scope";

import { createTRPCRouter, publicProcedure } from "../../trpc";

/**
 * Custom maps for viewers (docs/map-editor §6.2): which published maps the fan map and embeds can
 * switch to. The styles themselves come from GET /api/maps/:id/style/:theme.
 */

const SELECT = {
  id: true,
  name: true,
  creatorId: true,
  isLive: true,
  publishedVersion: true,
  template: true,
  thumbnailUrl: true,
  creator: { select: { name: true, profileUrl: true } },
} as const;

type Row = Prisma.CustomMapGetPayload<{ select: typeof SELECT }>;

export type ViewerMap = {
  id: string;
  name: string;
  owner: { kind: "platform" | "brand"; name: string | null; logo: string | null };
  isLive: boolean;
  publishedVersion: number;
  /** Whether it has a 3D view (from its template); maps without one stay flat with 3D locked. */
  has3d: boolean;
  thumbnailUrl: string | null;
};

const present = (r: Row): ViewerMap => ({
  id: r.id,
  name: r.name,
  owner: r.creator
    ? { kind: "brand", name: r.creator.name, logo: r.creator.profileUrl ?? null }
    : { kind: "platform", name: null, logo: null },
  isLive: r.isLive,
  publishedVersion: r.publishedVersion,
  has3d: templateSupports3d(r.template),
  thumbnailUrl: r.thumbnailUrl,
});

const PUBLISHED = { publishedBy: { not: null } } as const;

/**
 * The maps viewers may switch to, and which one opens by default (null = Default):
 * - fan map: this platform's published maps + listed brand maps (docs/map-editor P1); the
 *   platform's live map opens first;
 * - embed (`creatorId`): the brand's published maps + its platform's; the brand's live map
 *   opens first, else the platform's.
 */
export async function viewerMaps(
  db: Pick<Db, "customMap" | "creator">,
  platform: ScopePlatform,
  creatorId?: string,
): Promise<{ maps: ViewerMap[]; defaultId: string | null }> {
  let rows: Row[];
  let defaultId: string | null;
  if (creatorId) {
    const brand = await db.creator.findUnique({
      where: { id: creatorId },
      select: { platformId: true },
    });
    const scope = platformScope({ platform });
    if (!brand || (scope.platformId && scope.platformId !== brand.platformId))
      return { maps: [], defaultId: null };
    rows = await db.customMap.findMany({
      where: {
        ...PUBLISHED,
        platformId: brand.platformId,
        OR: [{ creatorId }, { creatorId: null }],
      },
      select: SELECT,
      orderBy: [{ isLive: "desc" }, { name: "asc" }],
    });
    defaultId =
      rows.find((r) => r.creatorId === creatorId && r.isLive)?.id ??
      rows.find((r) => r.creatorId === null && r.isLive)?.id ??
      null;
  } else {
    rows = await db.customMap.findMany({
      where: {
        ...PUBLISHED,
        OR: [
          { platformId: platform.id, creatorId: null },
          { ...platformScope({ platform }), creatorId: { not: null }, listed: true },
        ],
      },
      select: SELECT,
      orderBy: [{ isLive: "desc" }, { name: "asc" }],
    });
    defaultId = rows.find((r) => r.creatorId === null && r.isLive)?.id ?? null;
  }
  // Platform maps first, then brands.
  rows.sort((a, b) => Number(a.creatorId !== null) - Number(b.creatorId !== null));
  return { maps: rows.map(present), defaultId };
}

/**
 * The custom map a website embed shows (docs/map-editor §7.3): the one the brand picked (if it's
 * still published and is the brand's own or its platform's), else the brand's live map, else its
 * platform's. Null = Default. Embeds can't be pointed at another map from the URL.
 */
export async function embedMap(
  db: Pick<Db, "customMap" | "creator">,
  { creatorId, mapId }: { creatorId: string | null; mapId: string | null },
): Promise<{ id: string; version: number; has3d: boolean } | null> {
  if (!creatorId) return null;
  const brand = await db.creator.findUnique({
    where: { id: creatorId },
    select: { platformId: true },
  });
  if (!brand) return null;
  const rows = await db.customMap.findMany({
    where: {
      ...PUBLISHED,
      platformId: brand.platformId,
      OR: [{ creatorId }, { creatorId: null }],
      ...(mapId ? { AND: [{ OR: [{ id: mapId }, { isLive: true }] }] } : { isLive: true }),
    },
    select: { id: true, creatorId: true, isLive: true, publishedVersion: true, template: true },
  });
  const pick =
    (mapId ? rows.find((r) => r.id === mapId) : undefined) ??
    rows.find((r) => r.creatorId === creatorId && r.isLive) ??
    rows.find((r) => r.creatorId === null && r.isLive);
  return pick
    ? { id: pick.id, version: pick.publishedVersion, has3d: templateSupports3d(pick.template) }
    : null;
}

export const mapsRouter = createTRPCRouter({
  list: publicProcedure
    .input(z.object({ creatorId: z.string().optional() }).optional())
    .query(({ ctx, input }) => viewerMaps(ctx.db, ctx.platform, input?.creatorId)),
});
