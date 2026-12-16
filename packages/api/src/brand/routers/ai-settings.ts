// The AI & credits page (keys, models, usage) and the AI usage pill.
//
// Brands save their own OpenAI / Gemini keys (encrypted; only the last 4 characters come back)
// and pick a provider and model per kind of work. Admins use the platform's keys and only pick
// models. Usage: a person sees their own; admins can look at any brand on their platform.
import { z } from "zod";

import {
  canStoreKeys,
  clearChoice,
  CURATED,
  listChoices,
  listKeys,
  liveModels,
  markKey,
  modelFitsSlot,
  platformProviders,
  PROVIDERS,
  providerServes,
  readKey,
  removeKey,
  saveKey,
  setChoice,
  SLOTS,
  toCredits,
  type KeyStatus,
} from "@wadzzo/ai";
import { Prisma, type Db } from "@wadzzo/db";
import { AppError, ErrorCodes, isAppError } from "@wadzzo/errors";
import { isInPlatformScope, platformScope } from "@wadzzo/platform/scope";

import { aiStatus, isAiAdmin } from "../server/ai/run-ai";
import { createTRPCRouter, protectedProcedure } from "../trpc";

const providerInput = z.enum(PROVIDERS);
const slotInput = z.enum(SLOTS);

type Ctx = {
  db: Db;
  session: { user: { id: string } };
  platform: { id: string; isRoot: boolean };
};

/** Only brands keep keys (an admin's AI runs on the platform's keys). */
async function assertBrand(ctx: Ctx) {
  const creator = await ctx.db.creator.findUnique({
    where: { id: ctx.session.user.id },
    select: { id: true },
  });
  if (!creator)
    throw new AppError(ErrorCodes.AUTH_NOT_A_CREATOR, {
      message: "Only brands can connect their own AI provider",
    });
}

/** Whose usage a screen shows: your own, a brand (admins), or every brand on the platform. */
type Target = {
  /** Filter for AiUsage rows (Prisma). */
  where: Prisma.AiUsageWhereInput;
  /** The same filter in SQL (for per-day sums). */
  sql: Prisma.Sql;
  /** Whose free uses and keys apply (null for "all brands"). */
  ownerId: string | null;
  scope: "self" | "brand" | "all";
};

/**
 * Whose usage to show: your own, or (admins only) a brand on this platform, or "all" brands.
 * A brand's own view is everything billed to it; an admin's own view is what they ran.
 */
async function usageTarget(ctx: Ctx, creatorId?: string): Promise<Target> {
  const me = ctx.session.user.id;
  if (!creatorId || creatorId === me) {
    const admin = await isAiAdmin(me);
    return admin
      ? { where: { userId: me }, sql: Prisma.sql`"userId" = ${me}`, ownerId: me, scope: "self" }
      : {
          where: { creatorId: me },
          sql: Prisma.sql`"creatorId" = ${me}`,
          ownerId: me,
          scope: "self",
        };
  }
  if (!(await isAiAdmin(me)))
    throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
      message: "Only admins can view other brands",
    });
  if (creatorId === "all") {
    const { platformId } = platformScope(ctx);
    return {
      where: platformId ? { platformId } : {},
      sql: platformId ? Prisma.sql`"platformId" = ${platformId}` : Prisma.sql`TRUE`,
      ownerId: null,
      scope: "all",
    };
  }
  const brand = await ctx.db.creator.findUnique({
    where: { id: creatorId },
    select: { platformId: true },
  });
  if (!brand || !isInPlatformScope(ctx, brand.platformId))
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Brand not found" });
  return {
    where: { creatorId },
    sql: Prisma.sql`"creatorId" = ${creatorId}`,
    ownerId: creatorId,
    scope: "brand",
  };
}

const rangeWhere = (from?: Date, to?: Date): Prisma.AiUsageWhereInput =>
  (from ?? to) ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {};

/** History filters (all optional). */
const historyFilters = z.object({
  creatorId: z.string().optional(),
  from: z.date().optional(),
  to: z.date().optional(),
  operation: z.string().max(60).optional(),
  provider: providerInput.optional(),
  keySource: z.enum(["brand", "platform"]).optional(),
  status: z.enum(["ok", "failed"]).optional(),
});

function historyWhere(target: Target, f: z.infer<typeof historyFilters>): Prisma.AiUsageWhereInput {
  return {
    ...target.where,
    ...rangeWhere(f.from, f.to),
    ...(f.operation ? { operation: f.operation } : {}),
    ...(f.provider ? { provider: f.provider } : {}),
    ...(f.keySource ? { keySource: f.keySource } : {}),
    ...(f.status === "ok"
      ? { status: "ok" }
      : f.status === "failed"
        ? { status: { not: "ok" } }
        : {}),
  };
}

/** Names for the people and brands on a page of rows. */
async function namesFor(ctx: Ctx, rows: { userId: string; creatorId: string | null }[]) {
  const ids = [...new Set(rows.flatMap((r) => [r.userId, r.creatorId ?? ""]).filter(Boolean))];
  const [users, brands] = await Promise.all([
    ctx.db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, email: true },
    }),
    ctx.db.creator.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
  ]);
  const user = new Map(users.map((u) => [u.id, u.name ?? u.email ?? null]));
  const brand = new Map(brands.map((b) => [b.id, b.name]));
  return {
    by: (id: string) =>
      id === "anonymous"
        ? "Widget visitor"
        : (brand.get(id) ?? user.get(id) ?? `${id.slice(0, 4)}…${id.slice(-4)}`),
    brand: (id: string | null) => (id ? (brand.get(id) ?? null) : null),
  };
}

const startOfUtcDay = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

export const aiSettingsRouter = createTRPCRouter({
  /** Everything the AI connections screen shows. */
  overview: protectedProcedure.query(async ({ ctx }) => {
    const me = ctx.session.user.id;
    const [isAdmin, keys, choices, status] = await Promise.all([
      isAiAdmin(me),
      listKeys(ctx.db, me),
      listChoices(ctx.db, me),
      aiStatus(me),
    ]);
    const isBrand = Boolean(
      await ctx.db.creator.findUnique({ where: { id: me }, select: { id: true } }),
    );
    return {
      isAdmin,
      isBrand,
      canStoreKeys: canStoreKeys(),
      platformProviders: platformProviders(),
      keys,
      choices,
      status,
    };
  }),

  /** Check a key with the provider (a free call), then store it encrypted. */
  saveKey: protectedProcedure
    .input(
      z.object({
        provider: providerInput,
        apiKey: z.string().trim().min(10, "That doesn't look like an API key").max(400),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertBrand(ctx);
      if (!canStoreKeys())
        throw new AppError(ErrorCodes.CONFIG_MISSING, {
          message: "Saving AI keys isn't set up on this server yet. Ask an admin.",
        });
      const models = await liveModels(input.provider, input.apiKey);
      await saveKey(ctx.db, ctx.session.user.id, input.provider, input.apiKey, models);
      return { provider: input.provider, last4: input.apiKey.slice(-4), models: models.length };
    }),

  /** Ask the provider about a saved key again (also clears an old failure once it works). */
  testKey: protectedProcedure
    .input(z.object({ provider: providerInput }))
    .mutation(async ({ ctx, input }) => {
      await assertBrand(ctx);
      const me = ctx.session.user.id;
      const apiKey = await readKey(ctx.db, me, input.provider);
      if (!apiKey)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "No key saved for that provider",
        });
      try {
        const models = await liveModels(input.provider, apiKey);
        await markKey(ctx.db, me, input.provider, "ok", null, models);
        return { status: "ok" as KeyStatus, message: null };
      } catch (e) {
        if (!isAppError(e) || e.code !== ErrorCodes.AI_KEY_REJECTED) throw e;
        const status = (e.details?.status as KeyStatus | undefined) ?? "error";
        await markKey(ctx.db, me, input.provider, status, e.message);
        return { status, message: e.message };
      }
    }),

  removeKey: protectedProcedure
    .input(z.object({ provider: providerInput }))
    .mutation(async ({ ctx, input }) => {
      await removeKey(ctx.db, ctx.session.user.id, input.provider);
      return { provider: input.provider };
    }),

  /** Pick the provider and model for one kind of work. */
  setChoice: protectedProcedure
    .input(
      z.object({ slot: slotInput, provider: providerInput, model: z.string().min(1).max(120) }),
    )
    .mutation(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      if (!providerServes(input.provider, input.slot))
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "That provider can't do this kind of work yet",
        });
      const isAdmin = await isAiAdmin(me);
      if (isAdmin && !platformProviders().includes(input.provider))
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "The platform has no key for that provider",
        });
      // Brands: a model from the curated list, or one their own key lists for this slot.
      const live = isAdmin
        ? []
        : ((await listKeys(ctx.db, me)).find((k) => k.provider === input.provider)?.models ?? []);
      const allowed =
        CURATED[input.provider][input.slot].includes(input.model) ||
        (input.slot !== "map" &&
          live.includes(input.model) &&
          modelFitsSlot(input.provider, input.model, input.slot));
      if (!allowed)
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "That model isn't offered here",
        });
      await setChoice(ctx.db, me, input);
      return input;
    }),

  clearChoice: protectedProcedure
    .input(z.object({ slot: slotInput }))
    .mutation(async ({ ctx, input }) => {
      await clearChoice(ctx.db, ctx.session.user.id, input.slot);
      return input;
    }),

  /** Totals for the pill and its popover: today and the last `days` days. */
  /**
   * What one AI answer cost, for the coin beside the button that asked: the calls of one job
   * (`jobId`, or `jobIds` for the map editor's plan + edit + look), or your own calls of these
   * `operations` since `since` (an answer that runs while the page waits). Rows are written
   * before the answer returns, so this is complete once the answer is on screen.
   */
  callCost: protectedProcedure
    .input(
      z.object({
        since: z.date(),
        operations: z.array(z.string().max(60)).max(10).optional(),
        jobId: z.string().max(100).optional(),
        jobIds: z.array(z.string().max(100)).max(20).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      const admin = await isAiAdmin(me);
      // A worker job logs to the brand (an admin's run too), so admins look a job up by its id
      // alone; a brand sees what it ran or was billed for.
      const byJob = Boolean(input.jobIds?.length || input.jobId);
      const where: Prisma.AiUsageWhereInput =
        byJob && admin ? {} : { OR: [{ userId: me }, { creatorId: me }] };
      if (input.jobIds?.length) where.jobId = { in: input.jobIds };
      else if (input.jobId) where.jobId = input.jobId;
      else {
        // A little slack for clock differences between the browser and the server.
        where.createdAt = { gte: new Date(input.since.getTime() - 5_000) };
        if (input.operations?.length) where.operation = { in: input.operations };
      }
      const rows = await ctx.db.aiUsage.findMany({
        where,
        orderBy: { createdAt: "asc" },
        take: 200,
        select: {
          model: true,
          keySource: true,
          status: true,
          costMicroUsd: true,
          inputTokens: true,
          outputTokens: true,
          images: true,
        },
      });
      const costMicroUsd = rows.reduce((s, r) => s + r.costMicroUsd, 0);
      const sources = [...new Set(rows.map((r) => r.keySource))];
      return {
        calls: rows.length,
        failedCalls: rows.filter((r) => r.status !== "ok").length,
        usd: costMicroUsd / 1_000_000,
        credits: toCredits(costMicroUsd),
        inputTokens: rows.reduce((s, r) => s + r.inputTokens, 0),
        outputTokens: rows.reduce((s, r) => s + r.outputTokens, 0),
        images: rows.reduce((s, r) => s + r.images, 0),
        models: [...new Set(rows.map((r) => r.model))],
        /** "brand": the brand's own key (the provider bills it); "platform": ours; "mixed": both. */
        keySource: sources.length > 1 ? "mixed" : (sources[0] ?? "platform"),
        /** On the platform's keys for a brand: its free daily uses. */
        free: !admin && rows.length > 0 && rows.every((r) => r.keySource === "platform"),
        /** A call used a model with no price listed, so the cost shown is too low. */
        unpriced: rows.some((r) => r.costMicroUsd === 0 && r.status === "ok"),
      };
    }),

  usage: protectedProcedure
    .input(
      z.object({
        creatorId: z.string().optional(),
        days: z.number().int().min(1).max(90).default(30),
      }),
    )
    .query(async ({ ctx, input }) => {
      const target = await usageTarget(ctx, input.creatorId);
      const since = new Date(Date.now() - input.days * 86_400_000);
      const today = startOfUtcDay();
      const [day, range, byOperation, status] = await Promise.all([
        ctx.db.aiUsage.aggregate({
          where: { ...target.where, createdAt: { gte: today } },
          _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
          _count: true,
        }),
        ctx.db.aiUsage.aggregate({
          where: { ...target.where, createdAt: { gte: since } },
          _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
          _count: true,
        }),
        ctx.db.aiUsage.groupBy({
          by: ["operation", "keySource"],
          where: { ...target.where, createdAt: { gte: since } },
          _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
          _count: true,
        }),
        aiStatus(target.ownerId ?? ctx.session.user.id),
      ]);
      const totals = (a: typeof day) => ({
        calls: a._count,
        credits: toCredits(a._sum.costMicroUsd ?? 0),
        inputTokens: a._sum.inputTokens ?? 0,
        outputTokens: a._sum.outputTokens ?? 0,
      });
      return {
        today: totals(day),
        range: { days: input.days, ...totals(range) },
        byOperation: byOperation
          .map((g) => ({
            operation: g.operation,
            keySource: g.keySource,
            calls: g._count,
            credits: toCredits(g._sum.costMicroUsd ?? 0),
            inputTokens: g._sum.inputTokens ?? 0,
            outputTokens: g._sum.outputTokens ?? 0,
          }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls),
        status,
      };
    }),

  /** The AI page: totals (and the period before), credits per day, and where they went. */
  report: protectedProcedure
    .input(
      z.object({
        creatorId: z.string().optional(),
        from: z.date().optional(),
        to: z.date().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const target = await usageTarget(ctx, input.creatorId);
      const where = { ...target.where, ...rangeWhere(input.from, input.to) };
      const span = input.from ? (input.to ?? new Date()).getTime() - input.from.getTime() : 0;
      const before = input.from
        ? {
            ...target.where,
            createdAt: { gte: new Date(input.from.getTime() - span), lt: input.from },
          }
        : null;
      const sum = {
        costMicroUsd: true,
        inputTokens: true,
        outputTokens: true,
        images: true,
      } as const;
      const range = Prisma.sql`${input.from ? Prisma.sql`AND "createdAt" >= ${input.from}` : Prisma.empty}
        ${input.to ? Prisma.sql`AND "createdAt" < ${input.to}` : Prisma.empty}`;

      const [all, failed, ownKey, prev, daily, byOperation, byModel, byBrand, status] =
        await Promise.all([
          ctx.db.aiUsage.aggregate({ where, _sum: sum, _count: true }),
          ctx.db.aiUsage.count({ where: { ...where, status: { not: "ok" } } }),
          ctx.db.aiUsage.count({ where: { ...where, keySource: "brand" } }),
          before ? ctx.db.aiUsage.aggregate({ where: before, _sum: sum, _count: true }) : null,
          ctx.db.$queryRaw<{ day: string; micro: number; calls: number }[]>`
          SELECT to_char("createdAt", 'YYYY-MM-DD') AS day,
                 COALESCE(SUM("costMicroUsd"), 0)::float8 AS micro, COUNT(*)::int AS calls
          FROM "AiUsage" WHERE ${target.sql} ${range} GROUP BY 1 ORDER BY 1`,
          ctx.db.aiUsage.groupBy({ by: ["operation"], where, _sum: sum, _count: true }),
          ctx.db.aiUsage.groupBy({ by: ["provider", "model"], where, _sum: sum, _count: true }),
          target.scope === "all"
            ? ctx.db.aiUsage.groupBy({
                by: ["creatorId"],
                where: { ...where, creatorId: { not: null } },
                _sum: { costMicroUsd: true },
                _count: true,
                _max: { createdAt: true },
              })
            : Promise.resolve([]),
          target.ownerId ? aiStatus(target.ownerId) : Promise.resolve(null),
        ]);
      const brandNames = new Map(
        (
          await ctx.db.creator.findMany({
            where: { id: { in: byBrand.map((b) => b.creatorId ?? "") } },
            select: { id: true, name: true },
          })
        ).map((b) => [b.id, b.name]),
      );
      const totals = (a: typeof all) => ({
        calls: a._count,
        credits: toCredits(a._sum.costMicroUsd ?? 0),
        inputTokens: a._sum.inputTokens ?? 0,
        outputTokens: a._sum.outputTokens ?? 0,
        images: a._sum.images ?? 0,
      });
      const group = (g: {
        _count: number;
        _sum: {
          costMicroUsd: number | null;
          inputTokens: number | null;
          outputTokens: number | null;
          images: number | null;
        };
      }) => ({
        calls: g._count,
        credits: toCredits(g._sum.costMicroUsd ?? 0),
        tokens: (g._sum.inputTokens ?? 0) + (g._sum.outputTokens ?? 0),
        images: g._sum.images ?? 0,
      });
      return {
        scope: target.scope,
        totals: { ...totals(all), failed, ownKeyCalls: ownKey },
        previous: prev ? totals(prev) : null,
        daily: daily.map((d) => ({ day: d.day, credits: toCredits(d.micro), calls: d.calls })),
        byOperation: byOperation
          .map((g) => ({ operation: g.operation, ...group(g) }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls),
        byModel: byModel
          .map((g) => ({ provider: g.provider, model: g.model, ...group(g) }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls),
        byBrand: byBrand
          .map((b) => ({
            creatorId: b.creatorId!,
            name: brandNames.get(b.creatorId!) ?? "Unknown brand",
            calls: b._count,
            credits: toCredits(b._sum.costMicroUsd ?? 0),
            lastUsedAt: b._max.createdAt,
          }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls)
          .slice(0, 10),
        status,
      };
    }),

  /** The calls themselves, newest first: when, who, what, provider and model, tokens, cost. */
  history: protectedProcedure
    .input(
      historyFilters.extend({
        cursor: z.string().nullish(),
        limit: z.number().int().min(1).max(100).default(30),
      }),
    )
    .query(async ({ ctx, input }) => {
      const target = await usageTarget(ctx, input.creatorId);
      const rows = await ctx.db.aiUsage.findMany({
        where: historyWhere(target, input),
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: input.limit + 1,
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      });
      const page = rows.slice(0, input.limit);
      const names = await namesFor(ctx, page);
      return {
        items: page.map((r) => ({
          id: r.id,
          at: r.createdAt,
          operation: r.operation,
          provider: r.provider,
          model: r.model,
          keySource: r.keySource,
          inputTokens: r.inputTokens,
          cachedInputTokens: r.cachedInputTokens,
          outputTokens: r.outputTokens,
          reasoningTokens: r.reasoningTokens,
          images: r.images,
          credits: toCredits(r.costMicroUsd),
          durationMs: r.durationMs,
          status: r.status,
          error: r.error,
          jobId: r.jobId,
          mapId: r.mapId,
          by: names.by(r.userId),
          brand: names.brand(r.creatorId),
        })),
        nextCursor: rows.length > input.limit ? (page.at(-1)?.id ?? null) : null,
      };
    }),

  /** The filtered calls as rows for a CSV file (newest first, at most 10,000). */
  exportHistory: protectedProcedure.input(historyFilters).mutation(async ({ ctx, input }) => {
    const target = await usageTarget(ctx, input.creatorId);
    const rows = await ctx.db.aiUsage.findMany({
      where: historyWhere(target, input),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 10_000,
    });
    const names = await namesFor(ctx, rows);
    return rows.map((r) => ({
      at: r.createdAt,
      operation: r.operation,
      by: names.by(r.userId),
      brand: names.brand(r.creatorId) ?? "",
      provider: r.provider,
      model: r.model,
      keySource: r.keySource,
      inputTokens: r.inputTokens,
      cachedInputTokens: r.cachedInputTokens,
      outputTokens: r.outputTokens,
      reasoningTokens: r.reasoningTokens,
      images: r.images,
      credits: toCredits(r.costMicroUsd),
      usd: r.costMicroUsd / 1_000_000,
      durationMs: r.durationMs,
      status: r.status,
      error: r.error ?? "",
    }));
  }),

  /** Admins: brands on this platform, those that used AI most recently first. */
  creators: protectedProcedure
    .input(z.object({ search: z.string().trim().max(80).optional() }))
    .query(async ({ ctx, input }) => {
      if (!(await isAiAdmin(ctx.session.user.id)))
        throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, { message: "Admins only" });
      const since = new Date(Date.now() - 30 * 86_400_000);
      const used = await ctx.db.aiUsage.groupBy({
        by: ["creatorId"],
        where: { ...platformScope(ctx), creatorId: { not: null }, createdAt: { gte: since } },
        _sum: { costMicroUsd: true },
        _count: true,
        _max: { createdAt: true },
      });
      const usage = new Map(used.map((u) => [u.creatorId, u]));
      const brands = await ctx.db.creator.findMany({
        where: {
          ...platformScope(ctx),
          ...(input.search
            ? { name: { contains: input.search, mode: "insensitive" as const } }
            : {}),
        },
        select: { id: true, name: true, profileUrl: true },
        take: 200,
      });
      return brands
        .map((b) => {
          const u = usage.get(b.id);
          return {
            id: b.id,
            name: b.name,
            profileUrl: b.profileUrl,
            calls30d: u?._count ?? 0,
            credits30d: toCredits(u?._sum.costMicroUsd ?? 0),
            lastUsedAt: u?._max.createdAt ?? null,
          };
        })
        .sort(
          (a, b) =>
            (b.lastUsedAt?.getTime() ?? 0) - (a.lastUsedAt?.getTime() ?? 0) ||
            a.name.localeCompare(b.name),
        );
    }),
});
