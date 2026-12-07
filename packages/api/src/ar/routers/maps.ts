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
 * The base look (docs/layers, layer designs): a published map with no layer that is its owner's
 * live map. Viewers see it when no designed layer is on.
 * - fan map: the platform's;
 * - a brand (`creatorId`, for its page and embeds): the brand's, else its platform's.
 */
async function baseRow(
  db: Pick<Db, "customMap" | "creator">,
  /** The site asking; null = no site check (embeds resolve on the brand's own platform). */
  platform: ScopePlatform | null,
  creatorId?: string | null,
): Promise<Row | null> {
  const base = { ...PUBLISHED, layerId: null, isLive: true } as const;
  if (creatorId) {
    const brand = await db.creator.findUnique({
      where: { id: creatorId },
      select: { platformId: true },
    });
    const scope = platform ? platformScope({ platform }) : {};
    if (!brand || (scope.platformId && scope.platformId !== brand.platformId)) return null;
    const rows = await db.customMap.findMany({
      where: { ...base, platformId: brand.platformId, OR: [{ creatorId }, { creatorId: null }] },
      select: SELECT,
    });
    return rows.find((r) => r.creatorId === creatorId) ?? rows.find((r) => !r.creatorId) ?? null;
  }
  if (!platform) return null;
  const rows = await db.customMap.findMany({
    where: { ...base, platformId: platform.id, creatorId: null },
    select: SELECT,
  });
  return rows[0] ?? null;
}

const lookOf = (r: Row | null) =>
  r ? { id: r.id, version: r.publishedVersion, has3d: templateSupports3d(r.template) } : null;

/** The base look's style to load: `{ id, version, has3d }`, or null for today's Wadzzo map. */
export async function baseLook(
  db: Pick<Db, "customMap" | "creator">,
  platform: ScopePlatform,
  creatorId?: string | null,
) {
  return lookOf(await baseRow(db, platform, creatorId));
}

/**
 * GET /maps for mobile builds made before layer designs (they still show a map switcher): the
 * base look as the only map, live and opening first. Nothing to switch to, so nothing breaks.
 */
export async function viewerMaps(
  db: Pick<Db, "customMap" | "creator">,
  platform: ScopePlatform,
  creatorId?: string,
): Promise<{ maps: ViewerMap[]; defaultId: string | null }> {
  const row = await baseRow(db, platform, creatorId);
  return row ? { maps: [{ ...present(row), isLive: true }], defaultId: row.id } : { maps: [], defaultId: null };
}

/**
 * The look a website embed shows: its brand's base look, else its platform's, else Default.
 * `mapId` (the old per-embed map picker) is ignored.
 */
export async function embedMap(
  db: Pick<Db, "customMap" | "creator">,
  { creatorId }: { creatorId: string | null; mapId?: string | null },
): Promise<{ id: string; version: number; has3d: boolean } | null> {
  if (!creatorId) return null;
  return lookOf(await baseRow(db, null, creatorId));
}

export const mapsRouter = createTRPCRouter({
  /** For older clients with a map switcher: the base look as the only map. */
  list: publicProcedure
    .input(z.object({ creatorId: z.string().optional() }).optional())
    .query(({ ctx, input }) => viewerMaps(ctx.db, ctx.platform, input?.creatorId)),

  /** The base look (layer designs): the platform's, or with `creatorId` the brand's first. */
  base: publicProcedure
    .input(z.object({ creatorId: z.string().optional() }).optional())
    .query(({ ctx, input }) => baseLook(ctx.db, ctx.platform, input?.creatorId)),
});
