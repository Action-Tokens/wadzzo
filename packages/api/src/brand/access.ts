import type { Db } from "@wadzzo/db";
import {
  brandWorksOnPlatform,
  canAdminPlatform,
  isInPlatformScope,
  type ScopePlatform,
} from "@wadzzo/platform/scope";
import { AppError, ErrorCodes } from "@wadzzo/errors";

type AuthCtx = {
  db: Db;
  session: { user: { id: string } };
  platform: ScopePlatform;
};

/** The caller's admin row, if they may administer this deployment's platform. */
export async function getPlatformAdmin(ctx: AuthCtx) {
  const admin = await ctx.db.admin.findUnique({
    where: { id: ctx.session.user.id },
    select: {
      id: true,
      platformId: true,
      platform: { select: { isRoot: true } },
    },
  });
  return admin && canAdminPlatform(admin, ctx.platform) ? admin : null;
}

export async function isAdmin(ctx: AuthCtx) {
  return Boolean(await getPlatformAdmin(ctx));
}

/**
 * Whether ids belonging to the affected row are within this deployment's platform:
 * any of them is a brand of this platform, or (no brand among them) a user who
 * joined it. Always true on the root platform.
 */
async function ownersInPlatform(ctx: AuthCtx, ids: string[]) {
  if (ctx.platform.isRoot) return true;
  if (ids.length === 0) return false;
  const creators = await ctx.db.creator.findMany({
    where: { id: { in: ids } },
    select: { platformId: true },
  });
  if (creators.length > 0) return creators.some((c) => c.platformId === ctx.platform.id);
  const member = await ctx.db.userPlatform.findFirst({
    where: { userId: { in: ids }, platformId: ctx.platform.id },
    select: { userId: true },
  });
  return Boolean(member);
}

/**
 * Passes when the caller is one of `allowed` (e.g. the owner) or an admin of
 * this platform whose scope covers the owners.
 */
export async function assertOwnerOrAdmin(ctx: AuthCtx, ...allowed: (string | null | undefined)[]) {
  if (allowed.some((id) => id && id === ctx.session.user.id)) return;
  const owners = allowed.filter((id): id is string => Boolean(id));
  if (!(await isAdmin(ctx)) || !(await ownersInPlatform(ctx, owners))) {
    throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
      message: "Only the owner or an admin can do this",
    });
  }
}

/** The brand's platform, after checking this deployment may manage it (NOT_FOUND otherwise). */
export async function assertCreatorInScope(ctx: AuthCtx, creatorId: string) {
  const creator = await ctx.db.creator.findUnique({
    where: { id: creatorId },
    select: { platformId: true },
  });
  if (!creator || !isInPlatformScope(ctx, creator.platformId))
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Brand not found" });
  return creator.platformId;
}

/**
 * The brand a request acts for. With no `requestedId` (or the caller's own id) it
 * is the caller's own brand, which must be approved and work on this platform
 * (its own, or any brand on the root platform). Any
 * other brand needs an admin of this platform whose scope covers it.
 */
export async function resolveActingBrand(ctx: AuthCtx, requestedId?: string | null) {
  const userId = ctx.session.user.id;
  const creatorId = requestedId ?? userId;
  const creator = await ctx.db.creator.findUnique({
    where: { id: creatorId },
    select: { platformId: true, aprovalSend: true, approved: true },
  });

  if (creatorId === userId) {
    if (
      !creator?.aprovalSend ||
      creator.approved !== true ||
      !brandWorksOnPlatform(ctx.platform, creator.platformId)
    ) {
      throw new AppError(ErrorCodes.AUTH_NOT_A_CREATOR, {
        message: "Creator access requires an approved brand account",
      });
    }
  } else {
    if (!(await isAdmin(ctx)))
      throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
        message: "Only an admin can act for another brand",
      });
    if (!creator || !isInPlatformScope(ctx, creator.platformId))
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Brand not found" });
  }

  return { creatorId, platformId: creator.platformId };
}

/** How many brands one change may be made for at once (one copy each). */
export const MAX_BRANDS_PER_CHANGE = 50;

/**
 * The brands an admin picked together (Admin view, docs/layers), each checked to be one this
 * deployment may manage: all of them or NOT_FOUND, in the order asked, without repeats.
 */
export async function assertCreatorsInScope(ctx: AuthCtx, creatorIds: string[]) {
  const ids = [...new Set(creatorIds)];
  const rows = await ctx.db.creator.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, platformId: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => {
    const c = byId.get(id);
    if (!c || !isInPlatformScope(ctx, c.platformId))
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Brand not found" });
    return c;
  });
}

/** `assertCreatorsInScope` for a change made once per brand: also not for too many at once. */
export async function brandsForChange(ctx: AuthCtx, creatorIds: string[]) {
  if (new Set(creatorIds).size > MAX_BRANDS_PER_CHANGE)
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: `Choose up to ${MAX_BRANDS_PER_CHANGE} brands to make something for at once`,
    });
  return assertCreatorsInScope(ctx, creatorIds);
}

/**
 * Whose things a list shows: the caller's own, or (an admin with brands picked) those brands'.
 * For a Prisma `creatorId` filter.
 */
export async function listedBrands(ctx: AuthCtx, creatorIds?: string[]) {
  if (!creatorIds) return ctx.session.user.id;
  return { in: (await resolveActingBrands(ctx, creatorIds)).map((c) => c.id) };
}

/** Several brands a request acts for together: only an admin may, and each must be in scope. */
export async function resolveActingBrands(ctx: AuthCtx, creatorIds: string[]) {
  if (!(await isAdmin(ctx)))
    throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
      message: "Only an admin can act for other brands",
    });
  return assertCreatorsInScope(ctx, creatorIds);
}

/** Checks the user joined this deployment's platform (always true on the root platform). */
export async function assertUserInScope(ctx: AuthCtx, userId: string) {
  if (ctx.platform.isRoot) return;
  const member = await ctx.db.userPlatform.findUnique({
    where: { userId_platformId: { userId, platformId: ctx.platform.id } },
    select: { userId: true },
  });
  if (!member) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "User not found" });
}
