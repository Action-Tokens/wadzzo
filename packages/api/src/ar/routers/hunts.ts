import type { Prisma } from "@wadzzo/db";
import { z } from "zod";

import { AppError, ErrorCodes } from "@wadzzo/errors";
import { haversineMetres } from "@wadzzo/geo/map-geometry";
import { isInPlatformScope, platformScope } from "@wadzzo/platform/scope";
import { huntProgress, orderLockReason, readHuntMap } from "@wadzzo/schemas/hunt";

import { createTRPCRouter, protectedProcedure, publicProcedure } from "../..";
import { fanVisible, readPath } from "../../brand/server/hunts";
import { assertHuntRoom, progressStops, recordHuntCollect } from "../server/hunts";
import { imageOrPlatformUrl } from "@wadzzo/platform/branding";
import { writeClaimRow } from "./pins";

/**
 * ── Treasure hunts (docs/hunts) ──────────────────────────────────────────
 *
 * A paper map with spots to collect in order; each one adds a piece to a puzzle of the hunt's
 * cover. Spots are ordinary pins, so collecting is `pins.collect` / `collectByQr`, which also
 * enforce the order (assertClaimable) and join the fan. Progress is read from their collects.
 */

const SELECT = {
  id: true,
  title: true,
  maxPlayers: true,
  description: true,
  coverImage: true,
  huntMap: true,
  mapImage: true,
  order: true,
  path: true,
  distanceMetres: true,
  estMinutes: true,
  minLat: true,
  maxLat: true,
  minLng: true,
  maxLng: true,
  startDate: true,
  endDate: true,
  status: true,
  platformId: true,
  creator: { select: { id: true, name: true, profileUrl: true } },
  rewardGroup: {
    select: {
      id: true,
      hidden: true,
      approved: true,
      limit: true,
      remaining: true,
      multiPin: true,
      asset: { select: { name: true, code: true, thumbnail: true } },
      locations: { select: { id: true }, take: 1 },
    },
  },
  stops: {
    orderBy: { position: "asc" },
    select: {
      position: true,
      required: true,
      clue: true,
      locationGroupId: true,
      locationGroup: {
        select: {
          title: true,
          image: true,
          optimizedImage: true,
          latitude: true,
          longitude: true,
          approved: true,
          hidden: true,
          endDate: true,
          locations: {
            where: { hidden: false },
            select: { id: true, latitude: true, longitude: true },
            take: 1,
          },
        },
      },
    },
  },
  _count: { select: { runs: true } },
} satisfies Prisma.HuntSelect;

type Row = Prisma.HuntGetPayload<{ select: typeof SELECT }>;
type Db = Parameters<typeof progressStops>[0];

/** A hunt as the fan apps show it, with the viewer's progress (none when signed out). */
async function fanHunt(db: Db, row: Row, userId: string | null) {
  const stops = await progressStops(db, userId, row);
  const progress = huntProgress(stops);
  const run = userId
    ? await db.huntRun.findUnique({
        where: { userId_huntId: { userId, huntId: row.id } },
        select: { startedAt: true, completedAt: true, rewardConsumerId: true },
      })
    : null;
  const now = new Date();
  const reward = row.rewardGroup;
  const map = readHuntMap(row.huntMap);
  const rewardLive = reward?.asset && !reward.hidden && reward.approved === true;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    /** The picture the puzzle is cut from. */
    coverImage: row.coverImage,
    /** The paper map's picture. */
    mapImage: row.mapImage,
    /** What that picture was drawn from, to draw progress on top of it (`paperLayout`). */
    map: map?.start
      ? { title: row.title, start: map.start, bends: map.bends, drawings: map.drawings }
      : null,
    /** In order, or any order: each spot's `lockReason` already follows it. */
    order: row.order === "ANY" ? ("ANY" as const) : ("ORDERED" as const),
    path: readPath(row.path),
    distanceMetres: row.distanceMetres,
    estMinutes: row.estMinutes,
    bounds: { minLat: row.minLat, maxLat: row.maxLat, minLng: row.minLng, maxLng: row.maxLng },
    startDate: row.startDate.toISOString(),
    endDate: row.endDate.toISOString(),
    /** Over: fans who joined keep their pieces, and nothing more can be collected. */
    ended: row.status !== "LIVE" || row.endDate < now,
    brand: {
      id: row.creator.id,
      name: row.creator.name,
      imageUrl: imageOrPlatformUrl(row.creator.profileUrl),
    },
    runners: row._count.runs,
    spots: row.stops.map((s) => {
      const g = s.locationGroup;
      const point = g.locations[0];
      const done = stops.find((p) => p.position === s.position)?.done ?? false;
      // A spot whose pin was taken down or ran out of time can't be collected any more.
      const gone = g.hidden || g.approved !== true || g.endDate < now || !point;
      return {
        position: s.position,
        clue: s.clue,
        title: g.title,
        imageUrl: imageOrPlatformUrl(g.optimizedImage, g.image, row.creator.profileUrl),
        /** The pin's id as the app uses it (a location), for AR capture and the pin card. */
        pinId: point?.id ?? null,
        lat: point?.latitude ?? g.latitude,
        lng: point?.longitude ?? g.longitude,
        done,
        unavailable: !done && gone,
        lockReason: done ? null : orderLockReason(stops, s.position, row.order),
      };
    }),
    progress,
    run: run
      ? {
          startedAt: run.startedAt.toISOString(),
          completedAt: run.completedAt?.toISOString() ?? null,
        }
      : null,
    reward: rewardLive
      ? {
          name: reward.asset!.name,
          code: reward.asset!.code,
          thumbnail: reward.asset!.thumbnail,
          remaining: reward.remaining,
          limit: reward.limit,
          claimed: !!run?.rewardConsumerId,
          /** For "Claim to wallet" (claim.forPin) once claimed. */
          pinId: run?.rewardConsumerId ? (reward.locations[0]?.id ?? null) : null,
        }
      : null,
  };
}
export type FanHunt = Awaited<ReturnType<typeof fanHunt>>;

/** A hunt fans may see, or (for `joinedBy`) one that fan joined, even after it ended. */
async function load(
  db: Db,
  ctx: { platform: { id: string; isRoot: boolean } },
  id: string,
  joinedBy?: string,
) {
  const row = await db.hunt.findFirst({
    where: {
      id,
      ...(joinedBy
        ? { OR: [fanVisible(), { ...JOINED_KEEPS, runs: { some: { userId: joinedBy } } }] }
        : fanVisible()),
    },
    select: SELECT,
  });
  if (!row || !isInPlatformScope(ctx, row.platformId))
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Hunt not found" });
  return row;
}

/** What a fan who joined keeps seeing: any hunt that wasn't taken away, ended ones too. */
const JOINED_KEEPS = { hidden: false, mapImage: { not: null } } satisfies Prisma.HuntWhereInput;

export const huntsRouter = createTRPCRouter({
  /** Live hunts within `radiusKm` of a point (or everywhere, without one), nearest first. */
  nearby: publicProcedure
    .input(
      z
        .object({
          lat: z.number().min(-90).max(90).optional(),
          lng: z.number().min(-180).max(180).optional(),
          // Up to half the world round (20 000 km): every hunt, nearest first.
          radiusKm: z.number().positive().max(20_000).default(50),
          brandId: z.string().optional(),
          /** Sent by older app builds. Ignored: layers no longer pick maps. */
          map: z.string().min(1).max(64).optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const userId = ctx.session?.user.id ?? null;
      const at =
        input?.lat != null && input.lng != null ? { lat: input.lat, lng: input.lng } : null;
      const r = input?.radiusKm ?? 50;
      const dLat = r / 111.32;
      const dLng = at ? r / (111.32 * Math.max(Math.cos((at.lat * Math.PI) / 180), 0.01)) : 0;
      const rows = await ctx.db.hunt.findMany({
        where: {
          ...fanVisible(),
          ...platformScope(ctx),
          ...(input?.brandId ? { creatorId: input.brandId } : {}),
          ...(at
            ? {
                minLat: { lte: at.lat + dLat },
                maxLat: { gte: at.lat - dLat },
                minLng: { lte: at.lng + dLng },
                maxLng: { gte: at.lng - dLng },
              }
            : {}),
        },
        select: SELECT,
        orderBy: { publishedAt: "desc" },
        // With a place: sort them all by distance first, so the nearest 50 are kept.
        take: at ? 1000 : 50,
      });
      if (at) {
        const away = new Map(
          rows.map((t) => [
            t.id,
            haversineMetres(at, {
              lat: (t.minLat + t.maxLat) / 2,
              lng: (t.minLng + t.maxLng) / 2,
            }),
          ]),
        );
        rows.sort((a, b) => away.get(a.id)! - away.get(b.id)!);
      }
      return Promise.all(rows.slice(0, 50).map((row) => fanHunt(ctx.db, row, userId)));
    }),

  /**
   * Hunts whose bounds overlap a map's view: the route, its start and its spots, so the map draws
   * every hunt wherever it is looked at, not only those near the viewer. West > east is a view
   * across the date line: then any longitude matches (as `murals.inArea`).
   */
  inArea: publicProcedure
    .input(
      z.object({
        north: z.number().min(-90).max(90),
        south: z.number().min(-90).max(90),
        east: z.number().min(-180).max(180),
        west: z.number().min(-180).max(180),
        /** Sent by older app builds. Ignored: layers no longer pick maps. */
        map: z.string().min(1).max(64).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db.hunt.findMany({
        where: {
          ...fanVisible(),
          ...platformScope(ctx),
          minLat: { lte: input.north },
          maxLat: { gte: input.south },
          ...(input.west <= input.east
            ? { minLng: { lte: input.east }, maxLng: { gte: input.west } }
            : {}),
        },
        // Only what a line needs (one query, no progress): the map asks for this on every pan.
        select: {
          id: true,
          title: true,
          path: true,
          huntMap: true,
          coverImage: true,
          creator: { select: { profileUrl: true } },
          stops: {
            orderBy: { position: "asc" },
            select: {
              position: true,
              locationGroup: {
                select: {
                  latitude: true,
                  longitude: true,
                  locations: { where: { hidden: false }, select: { id: true }, take: 1 },
                },
              },
            },
          },
        },
        orderBy: { publishedAt: "desc" },
        take: 100,
      });
      return rows.map((t) => ({
        id: t.id,
        title: t.title,
        path: readPath(t.path),
        start: readHuntMap(t.huntMap)?.start ?? null,
        /** What each spot's puzzle piece is cut from: the cover, or the brand's picture. */
        picture: t.coverImage ?? imageOrPlatformUrl(t.creator.profileUrl),
        spots: t.stops.map((s) => ({
          position: s.position,
          /** The pin on the map that is this spot. */
          pinId: s.locationGroup.locations[0]?.id ?? null,
          lat: s.locationGroup.latitude,
          lng: s.locationGroup.longitude,
        })),
      }));
    }),

  get: publicProcedure.input(z.object({ id: z.string().min(1) })).query(async ({ ctx, input }) => {
    const userId = ctx.session?.user.id;
    const row = await load(ctx.db, ctx, input.id, userId);
    return fanHunt(ctx.db, row, userId ?? null);
  }),

  /** The hunts the viewer started, unfinished first. */
  mine: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    const runs = await ctx.db.huntRun.findMany({
      where: { userId, hunt: { ...JOINED_KEEPS, ...platformScope(ctx) } },
      select: { hunt: { select: SELECT } },
      orderBy: { startedAt: "desc" },
      take: 50,
    });
    const hunts = await Promise.all(runs.map((r) => fanHunt(ctx.db, r.hunt, userId)));
    return hunts.sort((a, b) => Number(a.progress.complete) - Number(b.progress.complete));
  }),

  /** "Start hunt": opens the fan's run (collecting a spot starts it too). */
  start: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const row = await load(ctx.db, ctx, input.id);
      await assertHuntRoom(ctx.db, userId, row);
      await ctx.db.huntRun.upsert({
        where: { userId_huntId: { userId, huntId: row.id } },
        create: { userId, huntId: row.id, platformId: ctx.platform.id },
        update: {},
      });
      // Spots collected before starting count straight away (and may finish it).
      const first = row.stops[0];
      if (first) await recordHuntCollect(ctx.db, userId, first.locationGroupId, ctx.platform.id);
      return fanHunt(ctx.db, row, userId);
    }),

  /**
   * The finishing reward: collects the hunt's reward drop for the fan, once. From there it is
   * a collected pin, so "Claim to wallet" (claim.forPin / prepare) delivers it.
   */
  claimReward: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const row = await load(ctx.db, ctx, input.id);
      const reward = row.rewardGroup;
      const point = reward?.locations[0];
      if (!reward?.asset || reward.hidden || reward.approved !== true || !point)
        throw new AppError(ErrorCodes.ITEM_NOT_AVAILABLE, {
          message: "This hunt has no reward to claim",
        });

      const stops = await progressStops(ctx.db, userId, row);
      if (!huntProgress(stops).complete)
        throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
          message: "Finish the hunt to claim its reward",
        });

      const run = await ctx.db.huntRun.upsert({
        where: { userId_huntId: { userId, huntId: row.id } },
        create: { userId, huntId: row.id, platformId: ctx.platform.id, completedAt: new Date() },
        update: {},
        select: { id: true, completedAt: true, rewardConsumerId: true },
      });
      if (run.rewardConsumerId)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "You've already claimed this reward",
        });

      // Takes one from the reward's stock and writes the collect (refuses a second one).
      const claim = await writeClaimRow(
        ctx.db,
        userId,
        point,
        { id: reward.id, multiPin: reward.multiPin, remaining: reward.remaining },
        ctx.platform.id,
      );
      await ctx.db.huntRun.update({
        where: { id: run.id },
        data: { rewardConsumerId: claim.id, completedAt: run.completedAt ?? new Date() },
      });
      return { pinId: point.id, redeemCode: claim.redeemCode };
    }),
});
