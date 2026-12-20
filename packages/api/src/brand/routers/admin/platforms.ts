import { z } from "zod";

import { adminProcedure, createTRPCRouter, superAdminProcedure } from "../../trpc";
import { logAudit } from "@wadzzo/platform/server";
import { canEditPlatformSeasons } from "@wadzzo/platform/scope";
import { AppError, ErrorCodes } from "@wadzzo/errors";

import { readEditableSeasonalThemes, saveSeasonalThemes } from "../../../shared/seasonal-themes";

const PlatformInput = z.object({
  /** slug; must equal the deployment's PLATFORM_SLUG */
  id: z.string().regex(/^[a-z0-9-]{2,40}$/, "Lowercase letters, digits and dashes"),
  name: z.string().trim().min(1).max(80),
  webUrl: z.url(),
  brandUrl: z.url(),
  assetCode: z.string().trim().max(12).nullable(),
  assetIssuer: z.string().trim().length(56).nullable(),
  active: z.boolean(),
});

const seasonDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A date");
const SeasonalTheme = z
  .object({ enabled: z.boolean(), startsOn: seasonDay, endsOn: seasonDay })
  .refine((theme) => theme.startsOn <= theme.endsOn, "The last day comes before the first");

const count = (rows: { platformId: string; _count: { _all: number } }[]) =>
  new Map(rows.map((r) => [r.platformId, r._count._all]));

/** White-label platforms (wadzzo + sub-platforms such as clintoncounty). */
export const platformsRouter = createTRPCRouter({
  /** This deployment's platform, for the shell (name, whether it's the root). */
  current: adminProcedure.query(({ ctx }) => ({
    id: ctx.platform.id,
    name: ctx.platform.name,
    isRoot: ctx.platform.isRoot,
    isSuperAdmin: ctx.isSuperAdmin,
  })),

  /** Platform picker for the Wadzzo admin filters. */
  options: superAdminProcedure.query(({ ctx }) =>
    ctx.db.platform.findMany({
      select: { id: true, name: true, isRoot: true },
      orderBy: [{ isRoot: "desc" }, { name: "asc" }],
    }),
  ),

  /** Every platform with its headline numbers. */
  list: superAdminProcedure.query(async ({ ctx }) => {
    const [platforms, users, brands, pins, claims, admins] = await Promise.all([
      ctx.db.platform.findMany({
        orderBy: [{ isRoot: "desc" }, { createdAt: "asc" }],
      }),
      ctx.db.userPlatform.groupBy({
        by: ["platformId"],
        _count: { _all: true },
      }),
      ctx.db.creator.groupBy({
        by: ["platformId"],
        where: { aprovalSend: true },
        _count: { _all: true },
      }),
      ctx.db.locationGroup.groupBy({
        by: ["platformId"],
        where: { hidden: false },
        _count: { _all: true },
      }),
      // collections are counted on the platform they were made on
      ctx.db.locationConsumer.groupBy({
        by: ["platformId"],
        _count: { _all: true },
      }),
      ctx.db.admin.groupBy({ by: ["platformId"], _count: { _all: true } }),
    ]);
    const [u, b, p, c, a] = [users, brands, pins, claims, admins].map(count);
    return platforms.map((pl) => ({
      ...pl,
      stats: {
        users: u!.get(pl.id) ?? 0,
        brands: b!.get(pl.id) ?? 0,
        pins: p!.get(pl.id) ?? 0,
        claims: c!.get(pl.id) ?? 0,
        admins: a!.get(pl.id) ?? 0,
      },
    }));
  }),

  /** Create or edit a platform. The root platform's slug and root flag never change. */
  save: superAdminProcedure
    .input(PlatformInput.extend({ isNew: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const { isNew, id, ...data } = input;
      const existing = await ctx.db.platform.findUnique({
        where: { id },
        select: { id: true },
      });
      if (isNew && existing)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "A platform with that slug already exists",
        });
      if (!isNew && !existing)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Platform not found" });

      const platform = isNew
        ? await ctx.db.platform.create({ data: { id, ...data } })
        : await ctx.db.platform.update({ where: { id }, data });
      await logAudit(ctx, {
        action: isNew ? "platform.create" : "platform.update",
        entityType: "Platform",
        entityId: id,
        targetPlatformId: id,
        meta: data,
      });
      return platform;
    }),

  /**
   * Christmas and New Year decorations of the platforms this portal may set: every platform's on
   * Wadzzo's portal, only its own on a partner platform's (shared/seasonal-themes).
   */
  seasonalThemes: adminProcedure.query(({ ctx }) =>
    readEditableSeasonalThemes(ctx.db, ctx.platform),
  ),

  /** Switch a platform's Christmas and New Year decorations on or off and set their dates. */
  saveSeasonalThemes: adminProcedure
    .input(
      z.object({
        platformId: PlatformInput.shape.id,
        christmas: SeasonalTheme,
        newYear: SeasonalTheme,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { platformId, ...themes } = input;
      if (!canEditPlatformSeasons(ctx.platform, platformId))
        throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
          message: "This portal can only set its own platform's holiday decorations.",
        });
      const existing = await ctx.db.platform.findUnique({
        where: { id: platformId },
        select: { id: true },
      });
      if (!existing)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Platform not found" });
      await saveSeasonalThemes(ctx.db, platformId, themes);
      await logAudit(ctx, {
        action: "platform.seasonal_themes",
        entityType: "Platform",
        entityId: platformId,
        targetPlatformId: platformId,
        meta: themes,
      });
      return { ok: true };
    }),
});
