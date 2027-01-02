import { AppError, ErrorCodes } from "@wadzzo/errors";
import { logAudit } from "@wadzzo/platform/server";
import { z } from "zod";

import {
  decideMurals,
  decideSchema,
  editMural,
  editMuralSchema,
  listMurals,
  muralById,
  muralCounts,
  muralStatusSchema,
} from "../server/mural-review";
import { createTRPCRouter, creatorProcedure } from "../trpc";

/**
 * Mural review for brands (docs/mural-review). Fans find murals, so they belong to the platform
 * they were scanned on, and every approved brand of that platform reviews the same ones: its own
 * platform's only, also on Wadzzo's portal. Brands never move coins (fraud), merge, or see who
 * scanned a mural, where they stood or what they earned: that stays with admins.
 */
const muralProcedure = creatorProcedure.use(async ({ ctx, next }) => {
  const brand = await ctx.db.creator.findUnique({
    where: { id: ctx.session.user.id },
    select: { platformId: true },
  });
  if (!brand) throw new AppError(ErrorCodes.AUTH_NOT_A_CREATOR);
  return next({
    ctx: { murals: { db: ctx.db, platform: { id: brand.platformId, isRoot: false } } },
  });
});

export const muralsRouter = createTRPCRouter({
  counts: muralProcedure.query(({ ctx }) => muralCounts(ctx.murals)),

  list: muralProcedure
    .input(z.object({ status: muralStatusSchema }))
    .query(async ({ ctx, input }) => {
      const { murals, ...rest } = await listMurals(ctx.murals, input.status);
      return { ...rest, murals: murals.map((m) => ({ ...m, finders: [] })) };
    }),

  byId: muralProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    const m = await muralById(ctx.murals, input.id);
    return {
      id: m.id,
      title: m.title,
      autoTitle: m.autoTitle,
      artist: m.artist,
      coverUrl: m.coverUrl,
      latitude: m.latitude,
      longitude: m.longitude,
      status: m.status,
      rejectReason: m.rejectReason,
      mergedIntoId: m.mergedIntoId,
      distinctScanners: m.distinctScanners,
      scanCount: m.scanCount,
      createdAt: m.createdAt,
      duplicates: m.duplicates,
      // The photos, to judge it and pick the cover. Nothing about the person.
      scans: m.scans.map((s) => ({
        id: s.id,
        createdAt: s.createdAt,
        keyframes: s.keyframes,
        platform: s.platform,
        discoveryRank: s.discoveryRank,
        borderline: s.borderline,
        newAccount: s.newAccount,
      })),
    };
  }),

  decide: muralProcedure.input(decideSchema).mutation(async ({ ctx, input }) => {
    const userId = ctx.session.user.id;
    const res = await decideMurals(ctx.murals, input, { userId, movesCoins: false });
    await logAudit(ctx, {
      action: `mural.${input.status.toLowerCase()}`,
      entityType: "Mural",
      entityId: input.ids.join(","),
      targetPlatformId: ctx.murals.platform.id,
      meta: { ids: input.ids, reason: input.reason ?? null, byBrand: true },
    });
    return res;
  }),

  edit: muralProcedure.input(editMuralSchema).mutation(async ({ ctx, input }) => {
    await editMural(ctx.murals, input);
    await logAudit(ctx, {
      action: "mural.edit",
      entityType: "Mural",
      entityId: input.id,
      targetPlatformId: ctx.murals.platform.id,
      meta: { byBrand: true },
    });
  }),
});
