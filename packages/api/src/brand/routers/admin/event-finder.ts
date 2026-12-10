import type { Db } from "@wadzzo/db";
import { enqueueJob, getJob } from "@wadzzo/jobs";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { assertInPlatformScope, logAudit, platformScope } from "@wadzzo/platform/server";
import { z } from "zod";

import { adminProcedure, createTRPCRouter } from "../../trpc";

/**
 * Admin › Event finder (docs/event-finder/README.md): daily event searches an admin sets up for a
 * brand and an area. The worker (apps/express-wadzzo/src/lib/event-finder.ts) runs each one at its
 * local hour and drops live event pins for the brand; this router only manages the watches and
 * reads what they did. Partner admins see their own platform's watches; Wadzzo admins all.
 */

const UNLIMITED = 999_999;

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const watchInput = z.object({
  id: z.string().optional(),
  creatorId: z.string().min(1, "Choose a brand"),
  areaName: z.string().trim().min(2, "Name the area to search").max(120),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusKm: z.number().min(1, "At least 1 km").max(150, "At most 150 km"),
  interests: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  maxPinsPerRun: z.number().int().min(1).max(50).default(10),
  runHour: z.number().int().min(0).max(23).default(6),
  timeZone: z.string().refine(isTimeZone, "Unknown time zone"),
  collectionLimit: z.number().int().min(1).max(UNLIMITED).default(UNLIMITED),
  autoCollect: z.boolean().default(false),
  active: z.boolean().default(true),
});

/** The watch, if this admin's panel may see it (else "not found"). */
async function watchInScope(
  ctx: Parameters<typeof assertInPlatformScope>[0] & { db: Db },
  id: string,
) {
  const watch = await ctx.db.eventWatch.findUnique({
    where: { id },
    select: { id: true, platformId: true, creatorId: true, areaName: true },
  });
  if (!watch)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Event search not found" });
  assertInPlatformScope(ctx, watch.platformId);
  return watch;
}

export const eventFinderRouter = createTRPCRouter({
  /** Every watch on this panel's platform (Wadzzo admins: every platform, or one). */
  list: adminProcedure
    .input(z.object({ platformId: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const watches = await ctx.db.eventWatch.findMany({
        where: platformScope(ctx, input?.platformId),
        orderBy: [{ active: "desc" }, { createdAt: "desc" }],
        include: {
          creator: { select: { id: true, name: true, profileUrl: true } },
          _count: { select: { found: true } },
        },
      });
      return watches.map(({ _count, ...w }) => ({ ...w, pinnedTotal: _count.found }));
    }),

  /** Create or change a watch. A new one (or one switched back on) runs on the worker's next look. */
  save: adminProcedure.input(watchInput).mutation(async ({ ctx, input }) => {
    const creator = await ctx.db.creator.findUnique({
      where: { id: input.creatorId },
      select: { id: true, platformId: true, approved: true },
    });
    if (!creator?.approved)
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Brand not found" });
    assertInPlatformScope(ctx, creator.platformId);

    const { id, ...fields } = input;
    const data = {
      ...fields,
      interests: [...new Set(fields.interests.map((i) => i.toLowerCase()))],
      platformId: creator.platformId,
    };
    if (id) {
      const before = await watchInScope(ctx, id);
      const watch = await ctx.db.eventWatch.update({
        where: { id },
        // Changing the run time or area takes effect from the next run, which is due now.
        data: { ...data, nextRunAt: new Date() },
      });
      await logAudit(ctx, {
        action: "eventFinder.update",
        entityType: "EventWatch",
        entityId: id,
        targetPlatformId: creator.platformId,
        meta: { areaName: input.areaName, creatorId: input.creatorId, was: before.areaName },
      });
      return watch;
    }
    const watch = await ctx.db.eventWatch.create({
      data: { ...data, createdById: ctx.session.user.id, nextRunAt: new Date() },
    });
    await logAudit(ctx, {
      action: "eventFinder.create",
      entityType: "EventWatch",
      entityId: watch.id,
      targetPlatformId: creator.platformId,
      meta: { areaName: input.areaName, creatorId: input.creatorId },
    });
    return watch;
  }),

  /** Pause or resume. Resuming runs it on the worker's next look. */
  setActive: adminProcedure
    .input(z.object({ id: z.string(), active: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const watch = await watchInScope(ctx, input.id);
      await ctx.db.eventWatch.update({
        where: { id: input.id },
        data: { active: input.active, ...(input.active ? { nextRunAt: new Date() } : {}) },
      });
      await logAudit(ctx, {
        action: input.active ? "eventFinder.resume" : "eventFinder.pause",
        entityType: "EventWatch",
        entityId: input.id,
        targetPlatformId: watch.platformId,
      });
      return { ok: true };
    }),

  /** Delete a watch. Pins it already dropped stay (they end with their events). */
  remove: adminProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const watch = await watchInScope(ctx, input.id);
    await ctx.db.eventWatch.delete({ where: { id: input.id } });
    await logAudit(ctx, {
      action: "eventFinder.delete",
      entityType: "EventWatch",
      entityId: input.id,
      targetPlatformId: watch.platformId,
      meta: { areaName: watch.areaName, creatorId: watch.creatorId },
    });
    return { ok: true };
  }),

  /** Run a watch now (also while paused). Doesn't move its daily run. */
  runNow: adminProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const watch = await watchInScope(ctx, input.id);
    const job = await enqueueJob(ctx.db, {
      type: "event_finder",
      creatorId: watch.creatorId,
      payload: { watchId: watch.id },
      // A second click while it runs reuses the same run.
      dedupe: true,
    });
    await logAudit(ctx, {
      action: "eventFinder.run",
      entityType: "EventWatch",
      entityId: watch.id,
      targetPlatformId: watch.platformId,
    });
    return { jobId: job.id };
  }),

  /** How a "Run now" is going: QUEUED, RUNNING, SUCCEEDED (with the run's summary) or FAILED. */
  runStatus: adminProcedure.input(z.object({ jobId: z.string() })).query(async ({ ctx, input }) => {
    const job = await getJob(ctx.db, input.jobId);
    const watchId = job?.type === "event_finder" ? job.payload.watchId : undefined;
    if (!job || typeof watchId !== "string")
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Run not found" });
    await watchInScope(ctx, watchId);
    return { status: job.status, result: job.result ?? null, error: job.lastError ?? null };
  }),

  /** The events a watch pinned, newest first, and whether each pin is still there. */
  found: adminProcedure
    .input(z.object({ id: z.string(), limit: z.number().int().min(1).max(100).default(50) }))
    .query(async ({ ctx, input }) => {
      await watchInScope(ctx, input.id);
      const rows = await ctx.db.foundEvent.findMany({
        where: { watchId: input.id },
        orderBy: { createdAt: "desc" },
        take: input.limit,
      });
      const pinIds = rows.flatMap((r) => (r.locationGroupId ? [r.locationGroupId] : []));
      const live = await ctx.db.locationGroup.findMany({
        where: { id: { in: pinIds } },
        select: { id: true, endDate: true },
      });
      const byId = new Map(live.map((p) => [p.id, p]));
      const now = new Date();
      return rows.map((r) => {
        const pin = r.locationGroupId ? byId.get(r.locationGroupId) : undefined;
        return {
          ...r,
          pinStatus: !pin
            ? ("deleted" as const)
            : pin.endDate < now
              ? ("ended" as const)
              : ("live" as const),
        };
      });
    }),
});
