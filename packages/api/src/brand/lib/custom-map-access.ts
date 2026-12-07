import type { Db } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { isInPlatformScope, type ScopePlatform } from "@wadzzo/platform/scope";

import { getPlatformAdmin, resolveActingBrand } from "../access";

/**
 * Who may do what with custom maps (docs/map-editor §5.3), in one place:
 * - a brand: its own maps;
 * - an admin of this deployment's platform: every map on it (platform maps and brand maps);
 * - a root (Wadzzo) admin: every map on every platform.
 * Maps the caller can't touch are RESOURCE_NOT_FOUND, so their existence isn't revealed.
 */

export type MapCtx = {
  db: Db;
  session: { user: { id: string } };
  platform: ScopePlatform;
};

/** A map's owner: a brand, or a platform (creatorId null) on that platform. */
export type MapOwner = { platformId: string; creatorId: string | null };

/** How a request names an owner: the caller's brand, the platform, or a brand an admin acts for. */
export type OwnerInput = "me" | "platform" | { creatorId: string };

export const ownerKey = (o: MapOwner) => `${o.platformId}:${o.creatorId ?? ""}`;

const notFound = () => new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Map not found" });

/**
 * The owner a list or create acts for. `platformId` only counts for root admins on the root
 * deployment (their platform filter); everyone else gets this deployment's platform.
 */
export async function resolveOwner(
  ctx: MapCtx,
  owner: OwnerInput,
  platformId?: string,
): Promise<MapOwner & { viaAdmin: boolean }> {
  if (owner === "me") {
    const brand = await resolveActingBrand(ctx);
    return { ...brand, viaAdmin: false };
  }
  if (owner === "platform") {
    const admin = await getPlatformAdmin(ctx);
    if (!admin)
      throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
        message: "Only admins can manage platform maps",
      });
    const target = ctx.platform.isRoot && platformId ? platformId : ctx.platform.id;
    if (target !== ctx.platform.id) {
      const exists = await ctx.db.platform.findUnique({
        where: { id: target },
        select: { id: true },
      });
      if (!exists)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Platform not found" });
    }
    return { platformId: target, creatorId: null, viaAdmin: true };
  }
  const brand = await resolveActingBrand(ctx, owner.creatorId);
  return { ...brand, viaAdmin: brand.creatorId !== ctx.session.user.id };
}

/**
 * The owner a new map is made for. A layer's design (docs/layers, layer designs) belongs to the
 * layer's brand, and only that brand or an admin of its platform may make it.
 */
export async function designOwner(
  ctx: MapCtx,
  input: { owner: OwnerInput; platformId?: string; for?: { layerId: string } | { base: true } },
): Promise<MapOwner & { viaAdmin: boolean }> {
  const layerId = input.for && "layerId" in input.for ? input.for.layerId : undefined;
  if (!layerId) return resolveOwner(ctx, input.owner, input.platformId);
  const layer = await ctx.db.pinLayer.findUnique({
    where: { id: layerId },
    select: { creatorId: true, platformId: true },
  });
  if (!layer) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Layer not found" });
  const owner = await resolveOwner(ctx, { creatorId: layer.creatorId });
  if (owner.creatorId !== layer.creatorId || owner.platformId !== layer.platformId)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Layer not found" });
  return owner;
}

/** Whether the caller may edit a map owned by `owner`; `viaAdmin` when only as an admin. */
export async function editAccess(
  ctx: MapCtx,
  owner: MapOwner,
): Promise<{ viaAdmin: boolean } | null> {
  if (owner.creatorId && owner.creatorId === ctx.session.user.id) return { viaAdmin: false };
  if (!isInPlatformScope(ctx, owner.platformId)) return null;
  return (await getPlatformAdmin(ctx)) ? { viaAdmin: true } : null;
}

const ACCESS_SELECT = { id: true, platformId: true, creatorId: true } as const;

/** Loads a map's owner and checks the caller may edit it (RESOURCE_NOT_FOUND otherwise). */
export async function loadMapForEdit(ctx: MapCtx, id: string) {
  const map = await ctx.db.customMap.findUnique({ where: { id }, select: ACCESS_SELECT });
  if (!map) throw notFound();
  const access = await editAccess(ctx, map);
  if (!access) throw notFound();
  return { ...map, viaAdmin: access.viaAdmin };
}

/**
 * Checks the maps a layer may be linked to (docs/map-editor P2): the layer's brand's own maps and
 * its platform's maps. Returns the ids, deduplicated.
 */
export async function checkLayerMaps(
  db: Pick<Db, "customMap">,
  layer: { creatorId: string; platformId: string },
  mapIds: readonly string[],
  /** Maps the layer is already on: kept even if they're unpublished now. */
  keep: readonly string[] = [],
): Promise<string[]> {
  const ids = [...new Set(mapIds)];
  if (!ids.length) return [];
  const maps = await db.customMap.findMany({
    where: { id: { in: ids } },
    select: { ...ACCESS_SELECT, name: true, publishedBy: true },
  });
  const ok = maps.filter(
    (m) =>
      m.platformId === layer.platformId &&
      (m.creatorId === null || m.creatorId === layer.creatorId),
  );
  if (ok.length !== ids.length)
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: "A layer can show on the brand's own maps and its platform's maps only",
    });
  // A draft has no published look to show the layer on: publish it first.
  const draft = ok.find((m) => m.publishedBy === null && !keep.includes(m.id));
  if (draft)
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: `Publish "${draft.name}" first to add layers to it`,
    });
  return ids;
}
