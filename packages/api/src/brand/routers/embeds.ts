import { EmbedGesture, EmbedPinSource, EmbedTheme, PinType } from "@wadzzo/db";
import type { Db } from "@wadzzo/db";
import { z } from "zod";

import { listedBrands, resolveActingBrand } from "../access";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { AppError, ErrorCodes } from "@wadzzo/errors";

/**
 * Website map embeds (`MapEmbed`). The map itself is served by the AR app at
 * `/embed/[id]`; this router only manages the saved settings and reads the
 * daily counters the AR app writes. Every call is for the caller's own brand, or
 * for a brand an admin of its platform may manage (`resolveActingBrand`).
 */

const httpUrl = z
  .string()
  .trim()
  .url("Enter a full link starting with https://")
  .refine((u) => /^https?:\/\//i.test(u), "Only http(s) links are allowed");

/** "https://www.Example.gov/path" → "example.gov". Mirrors the AR app's normalizeDomain. */
export function normalizeDomain(input: string): string | null {
  let host = input.trim().toLowerCase();
  if (!host) return null;
  try {
    host = new URL(host.includes("://") ? host : `https://${host}`).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  return /^(localhost|[a-z0-9-]+(\.[a-z0-9-]+)+)$/.test(host) ? host : null;
}

export const EmbedInput = z.object({
  name: z.string().trim().min(1, "Name the embed").max(80),
  enabled: z.boolean().default(true),
  centerLat: z.number().min(-85).max(85),
  centerLng: z.number().min(-180).max(180),
  zoom: z.number().min(2).max(18),
  userLocation: z.boolean(),
  gestureMode: z.enum(EmbedGesture),
  theme: z.enum(EmbedTheme),
  accentColor: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a colour"),
  pinSource: z.enum(EmbedPinSource),
  pinTypes: z.array(z.enum(PinType)).max(6),
  showFilterChips: z.boolean(),
  showSearch: z.boolean(),
  showNearby: z.boolean(),
  showMurals: z.boolean(),
  eventsLabel: z.string().trim().min(1).max(40),
  eventsUrl: httpUrl.nullable(),
  bountiesLabel: z.string().trim().min(1).max(40),
  bountiesUrl: httpUrl.nullable(),
  allowedDomains: z
    .array(z.string())
    .max(20)
    .transform((list, ctx) => {
      const out: string[] = [];
      for (const raw of list) {
        if (!raw.trim()) continue;
        const d = normalizeDomain(raw);
        if (!d) {
          ctx.addIssue({
            code: "custom",
            message: `"${raw}" isn't a website address`,
          });
          return z.NEVER;
        }
        if (!out.includes(d)) out.push(d);
      }
      return out;
    }),
});

type Ctx = Parameters<typeof resolveActingBrand>[0];

/** The embed, if it is the caller's own brand's or an admin may manage its brand. */
async function own(ctx: Ctx, id: string) {
  const notFound = () =>
    new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Embed not found" });
  const row = await ctx.db.mapEmbed.findUnique({ where: { id } });
  if (!row) throw notFound();
  // Someone else's reads as not found, so its existence isn't revealed.
  await resolveActingBrand(ctx, row.creatorId).catch(() => {
    throw notFound();
  });
  return row;
}

const utcDay = (daysAgo: number) => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() - daysAgo));
};

type Totals = {
  views: number;
  pinTaps: number;
  openClicks: number;
  eventsClicks: number;
  bountiesClicks: number;
};
const ZERO: Totals = {
  views: 0,
  pinTaps: 0,
  openClicks: 0,
  eventsClicks: 0,
  bountiesClicks: 0,
};

const ListInput = z
  .object({ creatorIds: z.array(z.string()).min(1).max(2000).optional() })
  .optional();

export const embedsRouter = createTRPCRouter({
  /** The caller's own, or those of the brands an admin has picked. */
  list: protectedProcedure.input(ListInput).query(async ({ ctx, input }) => {
    if (!input?.creatorIds) await resolveActingBrand(ctx);
    const creatorId = await listedBrands(ctx, input?.creatorIds);
    const rows = await ctx.db.mapEmbed.findMany({
      where: { creatorId },
      orderBy: { createdAt: "desc" },
      include: {
        creator: { select: { name: true } },
        stats: { where: { day: { gte: utcDay(29) } } },
      },
    });
    const since7 = utcDay(6).getTime();
    return rows.map(({ stats, ...row }) => {
      const sum = (days: typeof stats) =>
        days.reduce<Totals>(
          (t, d) => ({
            views: t.views + d.views,
            pinTaps: t.pinTaps + d.pinTaps,
            openClicks: t.openClicks + d.openClicks,
            eventsClicks: t.eventsClicks + d.eventsClicks,
            bountiesClicks: t.bountiesClicks + d.bountiesClicks,
          }),
          ZERO,
        );
      return {
        ...row,
        last7: sum(stats.filter((d) => d.day.getTime() >= since7)),
        last30: sum(stats),
      };
    });
  }),

  get: protectedProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    return own(ctx, input.id);
  }),

  /** Daily counters for the last `days` days, oldest first, gaps filled with zeros. */
  stats: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        days: z.number().int().min(7).max(90).default(30),
      }),
    )
    .query(async ({ ctx, input }) => {
      await own(ctx, input.id);
      const rows = await ctx.db.mapEmbedDailyStat.findMany({
        where: { embedId: input.id, day: { gte: utcDay(input.days - 1) } },
      });
      const byDay = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), r]));
      return Array.from({ length: input.days }, (_, i) => {
        const day = utcDay(input.days - 1 - i)
          .toISOString()
          .slice(0, 10);
        const r = byDay.get(day);
        return {
          day,
          ...(r
            ? {
                views: r.views,
                pinTaps: r.pinTaps,
                openClicks: r.openClicks,
                eventsClicks: r.eventsClicks,
                bountiesClicks: r.bountiesClicks,
              }
            : ZERO),
        };
      });
    }),

  /** `creatorId`: the brand an admin makes it for; left out = the caller's own. */
  create: protectedProcedure
    .input(EmbedInput.extend({ creatorId: z.string().optional() }))
    .mutation(async ({ ctx, input: { creatorId: forBrand, ...data } }) => {
      const brand = await resolveActingBrand(ctx, forBrand);
      const own = brand.creatorId === ctx.session.user.id;
      return ctx.db.mapEmbed.create({
        data: {
          ...data,
          creatorId: brand.creatorId,
          // An admin's goes on the brand's platform, as everything else made for a brand.
          platformId: own ? ctx.platform.id : brand.platformId,
        },
        select: { id: true },
      });
    }),

  update: protectedProcedure
    .input(z.object({ id: z.string(), data: EmbedInput }))
    .mutation(async ({ ctx, input }) => {
      await own(ctx, input.id);
      return ctx.db.mapEmbed.update({
        where: { id: input.id },
        data: input.data,
        select: { id: true },
      });
    }),

  setEnabled: protectedProcedure
    .input(z.object({ id: z.string(), enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await own(ctx, input.id);
      return ctx.db.mapEmbed.update({
        where: { id: input.id },
        data: { enabled: input.enabled },
        select: { id: true, enabled: true },
      });
    }),

  duplicate: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = await own(ctx, input.id);
      return ctx.db.mapEmbed.create({
        data: { ...rest, name: `${rest.name} (copy)`.slice(0, 80) },
        select: { id: true },
      });
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await own(ctx, input.id);
      await ctx.db.mapEmbed.delete({ where: { id: input.id } });
      return { deleted: true };
    }),
});
