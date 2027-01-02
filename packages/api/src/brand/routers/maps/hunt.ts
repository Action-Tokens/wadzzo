import { z } from "zod";

import { assertInPlatformScope, logAudit, platformScope } from "@wadzzo/platform/server";
import { saveHuntSchema, HUNT_STATUSES, MAX_HUNT_SPOTS } from "@wadzzo/schemas/hunt";

import { assertOwnerOrAdmin, listedBrands, resolveActingBrand } from "../../access";
import { AppError, ErrorCodes } from "@wadzzo/errors";

import { engineSession, mayUseEngine } from "../../assistant/run";
import { assistHunt } from "../../server/ai/hunt-assist";
import { createItemForBrand } from "../../server/stellar/item-for-brand";
import { hunts } from "../../server/hunts";
import { adminProcedure, createTRPCRouter, protectedProcedure } from "../../trpc";

type Ctx = Parameters<typeof assertOwnerOrAdmin>[0];

/** Loads a hunt and checks the caller may manage it (its brand, or an admin of its platform). */
async function owned(ctx: Ctx, id: string) {
  const service = hunts(ctx.db);
  const row = await service.find(id);
  assertInPlatformScope(ctx, row.platformId);
  await assertOwnerOrAdmin(ctx, row.creatorId);
  return { service, row };
}

/**
 * Treasure hunts (docs/hunts): a brand's paper map with its spots in order. The map maker saves
 * the whole hunt at once (`save`); review is admin-only.
 */
export const huntRouter = createTRPCRouter({
  /**
   * The brand's store items a hunt can give as its reward: the signed-in brand's own, or (an
   * admin acting for a brand, Admin › All maps) that brand's.
   */
  rewardItems: protectedProcedure
    .input(z.object({ creatorId: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const { creatorId } = await resolveActingBrand(ctx, input?.creatorId);
      return ctx.db.asset.findMany({
        where: { creatorId },
        orderBy: { id: "desc" },
        select: { id: true, code: true, issuer: true, thumbnail: true, limit: true },
      });
    }),

  /**
   * A new store item to give as a hunt's reward, made by an admin acting for a brand: the
   * brand's own item, the platform paying (docs/assistant). A brand makes its own with its wallet
   * (fan.item.create).
   */
  createRewardItem: protectedProcedure
    .input(z.object({ creatorId: z.string(), item: z.unknown() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      const { creatorId } = await resolveActingBrand(ctx, input.creatorId);
      const who = { userId, creatorId };
      if (creatorId === userId || !(await mayUseEngine(ctx.db, who)))
        throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
          message: "Only an admin acting for a brand makes its items this way.",
        });
      const session = await engineSession(ctx.db, who);
      if (!session) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND);
      return createItemForBrand({ ...ctx, session }, input.item, { actorId: userId });
    }),

  /** The brand's hunts, newest change first. */
  list: protectedProcedure
    .input(
      z
        .object({
          creatorId: z.string().optional(),
          /** Several brands' hunts together (an admin with more than one picked). */
          creatorIds: z.array(z.string()).min(1).max(2000).optional(),
          status: z.enum(HUNT_STATUSES).optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      if (input?.creatorIds)
        return hunts(ctx.db).list(
          { creatorId: await listedBrands(ctx, input.creatorIds), status: input.status },
          input.creatorIds.length,
        );
      const { creatorId } = await resolveActingBrand(ctx, input?.creatorId);
      return hunts(ctx.db).list({ creatorId, status: input?.status });
    }),

  get: protectedProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    const { service } = await owned(ctx, input.id);
    return service.get(input.id);
  }),

  /** Creates or updates the whole hunt: details, spots, map and reward. */
  save: protectedProcedure.input(saveHuntSchema).mutation(async ({ ctx, input }) => {
    if (input.id) {
      const { row } = await owned(ctx, input.id);
      return hunts(ctx.db).save({ creatorId: row.creatorId, platformId: row.platformId }, input);
    }
    const who = await resolveActingBrand(ctx, input.creatorId);
    return hunts(ctx.db).save(who, input);
  }),

  submit: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { service } = await owned(ctx, input.id);
      return service.submit(input.id);
    }),

  /** Stops it now: its spots leave the map, fans keep their pieces. */
  end: protectedProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const { service } = await owned(ctx, input.id);
    return service.end(input.id);
  }),

  /** A new draft with the same map and spots, to change freely. */
  duplicate: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { service } = await owned(ctx, input.id);
      return service.duplicate(input.id);
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { service } = await owned(ctx, input.id);
      return service.remove(input.id);
    }),

  /** ✦ Assist: a name, description and clues written from the spots (text only). */
  assist: protectedProcedure
    .input(
      z.object({
        creatorId: z.string().optional(),
        title: z.string().max(80).optional(),
        spots: z
          .array(z.object({ title: z.string().max(120), lat: z.number(), lng: z.number() }))
          .min(1)
          .max(MAX_HUNT_SPOTS),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { creatorId } = await resolveActingBrand(ctx, input.creatorId);
      return assistHunt(ctx.db, ctx.session.user.id, creatorId, input);
    }),

  stats: protectedProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    const { service } = await owned(ctx, input.id);
    return service.stats(input.id);
  }),

  // ── Admin review ──────────────────────────────────────────────────────

  reviewQueue: adminProcedure.query(({ ctx }) =>
    hunts(ctx.db).list({ status: "PENDING", ...platformScope(ctx) }),
  ),

  approve: adminProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const { service } = await owned(ctx, input.id);
    const t = await service.approve(input.id);
    await logAudit(ctx, { action: "hunt.approve", entityType: "Hunt", entityId: input.id });
    return t;
  }),

  reject: adminProcedure
    .input(z.object({ id: z.string(), note: z.string().trim().min(1, "Say what to fix").max(500) }))
    .mutation(async ({ ctx, input }) => {
      const { service } = await owned(ctx, input.id);
      const t = await service.reject(input.id, input.note);
      await logAudit(ctx, {
        action: "hunt.reject",
        entityType: "Hunt",
        entityId: input.id,
        meta: { note: input.note },
      });
      return t;
    }),
});
