import { z } from "zod";

import { AppError, ErrorCodes } from "@wadzzo/errors";
import { logAudit } from "@wadzzo/platform/server";

import { createTRPCRouter, superAdminProcedure } from "../../trpc";

const VERSION = /^\d+\.\d+\.\d+$/;

const ReleaseInput = z.object({
  platform: z.enum(["ios", "android"]),
  channel: z.enum(["store", "beta"]),
  version: z.string().trim().regex(VERSION, "Use A.B.C, like 6.2.0"),
  build: z.number().int().positive().max(1_000_000_000).nullable(),
  notes: z.array(z.string().trim().min(1).max(160)).max(3),
  url: z.url().or(z.literal("itms-beta://")).nullable(),
  force: z.boolean(),
});

/**
 * Admin › App releases (Wadzzo only): what the mobile app compares itself to.
 * Publishing a release makes older builds update (A or B behind, or `force`)
 * or offers the update (C or build behind). The newest row per platform +
 * channel counts; older ones stay as history. See `ar/mobile/version.ts`.
 */
export const appReleasesRouter = createTRPCRouter({
  list: superAdminProcedure.query(({ ctx }) =>
    ctx.db.appRelease.findMany({ orderBy: { createdAt: "desc" }, take: 60 }),
  ),

  publish: superAdminProcedure.input(ReleaseInput).mutation(async ({ ctx, input }) => {
    const release = await ctx.db.appRelease.create({
      data: { ...input, createdById: ctx.session.user.id },
    });
    await logAudit(ctx, {
      action: "app_release.publish",
      entityType: "AppRelease",
      entityId: release.id,
      meta: { ...input },
    });
    return release;
  }),

  /** Removes a release; the one before it (if any) counts again. */
  remove: superAdminProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const gone = await ctx.db.appRelease.delete({ where: { id: input.id } }).catch(() => null);
      if (!gone)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Release not found" });
      await logAudit(ctx, {
        action: "app_release.remove",
        entityType: "AppRelease",
        entityId: input.id,
        meta: { platform: gone.platform, channel: gone.channel, version: gone.version },
      });
      return { ok: true };
    }),
});
