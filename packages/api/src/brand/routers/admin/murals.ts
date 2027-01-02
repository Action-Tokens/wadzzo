import { AppError, ErrorCodes } from "@wadzzo/errors";
import { logAudit } from "@wadzzo/platform/server";
import { z } from "zod";

import {
  assertMuralsInScope,
  coinPosition,
  decideMurals,
  decideSchema,
  editMural,
  editMuralSchema,
  getSettings,
  listMurals,
  muralById,
  muralCounts,
  muralStatusSchema,
  NEW_ACCOUNT_DAYS,
} from "../../server/mural-review";
import { adminProcedure, createTRPCRouter, superAdminProcedure } from "../../trpc";

/**
 * Admin › Mural review (apps/ar/docs/murals/plan.md §9).
 *
 * Murals are discovered by users in the AR app, never created here. A mural
 * reaches PENDING once `confirmationsNeeded` different people have scanned
 * it; this router approves (shown on every map), rejects, edits, merges
 * duplicates, and owns the global MuralSettings row.
 *
 * Coins: rejecting as FRAUD takes back what each user earned from that mural,
 * never below 0 (plan §12.2). Moving it out of FRAUD gives back what was
 * taken, so undo is exact.
 */

export const muralsAdminRouter = createTRPCRouter({
  counts: adminProcedure.query(({ ctx }) => muralCounts(ctx)),

  list: adminProcedure
    .input(z.object({ status: muralStatusSchema }))
    .query(({ ctx, input }) => listMurals(ctx, input.status)),

  byId: adminProcedure
    .input(z.object({ id: z.string() }))
    .query(({ ctx, input }) => muralById(ctx, input.id)),

  /** Coins a FRAUD rejection would take back — for the confirm dialog. */
  revokePreview: adminProcedure
    .input(z.object({ ids: z.array(z.string()).min(1).max(200) }))
    .query(async ({ ctx, input }) => {
      await assertMuralsInScope(ctx, input.ids);
      const users = new Set<string>();
      let coins = 0;
      for (const id of input.ids) {
        for (const p of await coinPosition(ctx.db, id)) {
          if (p.net > 0) {
            users.add(p.userId);
            coins += p.net;
          }
        }
      }
      return { users: users.size, coins };
    }),

  decide: adminProcedure.input(decideSchema).mutation(async ({ ctx, input }) => {
    const { revoked } = await decideMurals(ctx, input, {
      userId: ctx.session.user.id,
      movesCoins: true,
    });
    await logAudit(ctx, {
      action: `mural.${input.status.toLowerCase()}`,
      entityType: "Mural",
      entityId: input.ids.join(","),
      meta: { ids: input.ids, reason: input.reason ?? null, revoked },
    });
    return { revoked };
  }),

  edit: adminProcedure.input(editMuralSchema).mutation(({ ctx, input }) => editMural(ctx, input)),

  /** Fold a duplicate into the record that stays. Scans, references and coins move across. */
  merge: adminProcedure
    .input(z.object({ fromId: z.string(), intoId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      if (input.fromId === input.intoId)
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Pick a different mural" });
      await assertMuralsInScope(ctx, [input.fromId, input.intoId]);
      const result = await ctx.db.$transaction(async (tx) => {
        const settings = await getSettings(tx);
        const [from, into] = await Promise.all([
          tx.mural.findUnique({ where: { id: input.fromId } }),
          tx.mural.findUnique({ where: { id: input.intoId } }),
        ]);
        if (!from || !into || from.mergedIntoId || into.mergedIntoId)
          throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Mural not found" });
        // Each platform's murals, scans and coins stay on that platform.
        if (from.platformId !== into.platformId)
          throw new AppError(ErrorCodes.VALIDATION_FAILED, {
            message: "Murals on different platforms can't be merged",
          });

        await tx.muralScan.updateMany({
          where: { muralId: from.id },
          data: { muralId: into.id },
        });
        await tx.muralEmbedding.updateMany({
          where: { muralId: from.id },
          data: { muralId: into.id },
        });
        await tx.coinLedger.updateMany({
          where: { muralId: from.id },
          data: { muralId: into.id },
        });

        const scanners = await tx.muralScan.findMany({
          where: { muralId: into.id },
          distinct: ["userId"],
          select: { userId: true },
        });
        const scanCount = await tx.muralScan.count({
          where: { muralId: into.id },
        });
        const promote =
          into.status === "DISCOVERED" && scanners.length >= settings.confirmationsNeeded;
        await tx.mural.update({
          where: { id: into.id },
          data: {
            distinctScanners: scanners.length,
            scanCount,
            title: into.title ?? from.title,
            artist: into.artist ?? from.artist,
            ...(promote ? { status: "PENDING" } : {}),
          },
        });
        await tx.mural.update({
          where: { id: from.id },
          data: { mergedIntoId: into.id, distinctScanners: 0, scanCount: 0 },
        });
        return { intoId: into.id };
      });
      await logAudit(ctx, {
        action: "mural.merge",
        entityType: "Mural",
        entityId: input.fromId,
        meta: { into: input.intoId },
      });
      return result;
    }),

  /**
   * Insights tab: volume, acceptance, Cloud Vision spend, coins, reject
   * reasons and the accounts worth a look — all from MuralScanSession, which
   * records every attempt (accepted or not) with the Vision units it cost.
   * Wadzzo only: scan sessions aren't recorded per platform.
   */
  insights: superAdminProcedure
    .input(z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) }))
    .query(async ({ ctx, input }) => {
      const since = new Date(Date.now() - input.days * 86_400_000);
      const where = { startedAt: { gte: since }, finishedAt: { not: null } };

      const [byOutcome, daily, coins, topUsers] = await Promise.all([
        ctx.db.muralScanSession.groupBy({
          by: ["outcome"],
          where,
          _count: { _all: true },
          _sum: { costUnits: true },
        }),
        ctx.db.$queryRaw<{ day: Date; accepted: bigint; rejected: bigint }[]>`
        SELECT date_trunc('day', "startedAt") AS day,
               count(*) FILTER (WHERE outcome = 'accepted') AS accepted,
               count(*) FILTER (WHERE outcome <> 'accepted') AS rejected
        FROM "MuralScanSession"
        WHERE "startedAt" >= ${since} AND "finishedAt" IS NOT NULL
        GROUP BY 1 ORDER BY 1`,
        ctx.db.coinLedger.groupBy({
          by: ["reason"],
          where: { createdAt: { gte: since } },
          _sum: { amount: true },
        }),
        ctx.db.muralScanSession.groupBy({
          by: ["userId"],
          where,
          _count: { _all: true },
          _sum: { costUnits: true },
          orderBy: { _count: { userId: "desc" } },
          take: 15,
        }),
      ]);

      // Per-user breakdown for the top accounts only.
      const ids = topUsers.map((u) => u.userId);
      const [users, perOutcome, earned] = await Promise.all([
        ctx.db.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true, image: true, joinedAt: true },
        }),
        ctx.db.muralScanSession.groupBy({
          by: ["userId", "outcome"],
          where: { ...where, userId: { in: ids } },
          _count: { _all: true },
        }),
        ctx.db.coinLedger.groupBy({
          by: ["userId"],
          where: {
            userId: { in: ids },
            createdAt: { gte: since },
            amount: { gt: 0 },
          },
          _sum: { amount: true },
        }),
      ]);

      const attempts = byOutcome.reduce((n, r) => n + r._count._all, 0);
      const accepted = byOutcome.find((r) => r.outcome === "accepted")?._count._all ?? 0;
      const units = byOutcome.reduce((n, r) => n + (r._sum.costUnits ?? 0), 0);
      const sum = (reason: string) => coins.find((c) => c.reason === reason)?._sum.amount ?? 0;

      // Fill empty days so the chart's x-axis is continuous.
      const byDay = new Map(daily.map((d) => [d.day.toISOString().slice(0, 10), d]));
      const days = Array.from({ length: input.days }, (_, i) => {
        const key = new Date(Date.now() - (input.days - 1 - i) * 86_400_000)
          .toISOString()
          .slice(0, 10);
        const d = byDay.get(key);
        return {
          day: key,
          accepted: Number(d?.accepted ?? 0),
          rejected: Number(d?.rejected ?? 0),
        };
      });

      const now = Date.now();
      return {
        days: input.days,
        totals: {
          attempts,
          accepted,
          acceptRate: attempts ? accepted / attempts : 0,
          visionUnits: units,
          // List prices after the free tier: tier 1 (label + safe search) is
          // one unit at $1.50/1k; tier 2 averages ~$2.75/1k per unit.
          estVisionUsd: Math.round(units * 0.0025 * 100) / 100,
          coinsIssued: sum("MURAL_SCAN") + sum("MURAL_DISCOVERY") + sum("ADMIN_ADJUST"),
          coinsRevoked: -sum("MURAL_REVOKE"),
        },
        daily: days,
        reasons: byOutcome
          .filter((r) => r.outcome && r.outcome !== "accepted")
          .map((r) => ({ code: r.outcome!, count: r._count._all }))
          .sort((a, b) => b.count - a.count),
        users: topUsers.map((u) => {
          const info = users.find((x) => x.id === u.userId);
          const mine = perOutcome.filter((o) => o.userId === u.userId);
          const count = (codes: string[]) =>
            mine
              .filter((o) => o.outcome && codes.includes(o.outcome))
              .reduce((n, o) => n + o._count._all, 0);
          return {
            id: u.userId,
            name: info?.name ?? null,
            image: info?.image ?? null,
            newAccount: Boolean(
              info?.joinedAt && now - info.joinedAt.getTime() < NEW_ACCOUNT_DAYS * 86_400_000,
            ),
            attempts: u._count._all,
            accepted: count(["accepted"]),
            spoofLike: count(["SCREEN", "WEB_COPY", "GPS_WEAK"]),
            visionUnits: u._sum.costUnits ?? 0,
            coins: earned.find((e) => e.userId === u.userId)?._sum.amount ?? 0,
          };
        }),
      };
    }),

  settings: adminProcedure.query(({ ctx }) => getSettings(ctx.db)),

  // One settings row drives every platform's mural coins, so only Wadzzo admins change it.
  updateSettings: superAdminProcedure
    .input(
      z.object({
        coinsPerScan: z.number().int().min(0).max(10_000),
        discoveryBonus: z.number().int().min(0).max(100_000),
        dailyScansPerMural: z.number().int().min(1).max(50),
        confirmationsNeeded: z.number().int().min(1).max(20),
      }),
    )
    .mutation(({ ctx, input }) =>
      ctx.db.muralSettings.upsert({
        where: { id: 1 },
        update: { ...input, updatedById: ctx.session.user.id },
        create: { id: 1, ...input, updatedById: ctx.session.user.id },
      }),
    ),
});
