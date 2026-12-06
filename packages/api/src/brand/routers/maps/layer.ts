import { z } from "zod";

import type { Db } from "@wadzzo/db";
import { DEFAULT_MAP } from "@wadzzo/map-style";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { assertInPlatformScope } from "@wadzzo/platform/server";
import { createLayerSchema, MAX_LAYERS_PER_BRAND, updateLayerSchema } from "@wadzzo/schemas/layer";

import { assertOwnerOrAdmin, resolveActingBrand } from "../../access";
import { checkLayerMaps } from "../../lib/custom-map-access";
import { createTRPCRouter, protectedProcedure } from "../../trpc";

/**
 * Map layers (docs/layers): a brand's own layers (Hospital, School…). On the base map the brand
 * selects one, and the pins, hotspots and trails it makes there go in it.
 */

type Ctx = Parameters<typeof assertOwnerOrAdmin>[0] & { db: Db };

/** Loads a layer and checks the caller may manage it (its brand, or an admin of its platform). */
async function ownedLayer(ctx: Ctx, id: string) {
  const layer = await ctx.db.pinLayer.findUnique({
    where: { id },
    select: { id: true, creatorId: true, platformId: true },
  });
  if (!layer) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Layer not found" });
  assertInPlatformScope(ctx, layer.platformId);
  await assertOwnerOrAdmin(ctx, layer.creatorId);
  return layer;
}

const LAYER_SELECT = {
  id: true,
  name: true,
  icon: true,
  color: true,
  maps: { select: { mapId: true } },
  onDefault: true,
  _count: { select: { locationGroups: true, hotspots: true, trails: true } },
} as const;

const OUT_SELECT = {
  id: true,
  name: true,
  icon: true,
  color: true,
  maps: { select: { mapId: true } },
  onDefault: true,
} as const;

const present = <T extends { maps: { mapId: string }[]; onDefault: boolean }>({
  maps,
  onDefault,
  ...l
}: T) => ({
  ...l,
  /** Maps it shows on: custom map ids, and "default" for the Default map. Empty = all maps. */
  mapIds: [...(onDefault ? [DEFAULT_MAP] : []), ...maps.map((m) => m.mapId)],
});

/** Splits a layer's map list into Default and the custom maps. */
const splitMaps = (ids: readonly string[]) => ({
  onDefault: ids.includes(DEFAULT_MAP),
  custom: ids.filter((id) => id !== DEFAULT_MAP),
});

export const layerRouter = createTRPCRouter({
  /** The brand's layers, by name, with how many pins, hotspots and trails are in each. */
  list: protectedProcedure
    .input(z.object({ creatorId: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const { creatorId } = await resolveActingBrand(ctx, input?.creatorId);
      const layers = await ctx.db.pinLayer.findMany({
        where: { creatorId },
        orderBy: { name: "asc" },
        select: LAYER_SELECT,
      });
      return layers.map(({ _count, ...l }) => ({
        ...present(l),
        pins: _count.locationGroups,
        hotspots: _count.hotspots,
        trails: _count.trails,
      }));
    }),

  /** A new layer. Names are free: a brand can have two "Hospital"s if it wants. */
  create: protectedProcedure.input(createLayerSchema).mutation(async ({ ctx, input }) => {
    const { creatorId, platformId } = await resolveActingBrand(ctx, input.creatorId);
    const count = await ctx.db.pinLayer.count({ where: { creatorId } });
    if (count >= MAX_LAYERS_PER_BRAND)
      throw new AppError(ErrorCodes.VALIDATION_FAILED, {
        message: `A brand can have ${MAX_LAYERS_PER_BRAND} layers. Delete one first.`,
      });
    const wanted = splitMaps(input.mapIds ?? []);
    const mapIds = await checkLayerMaps(ctx.db, { creatorId, platformId }, wanted.custom);
    const layer = await ctx.db.pinLayer.create({
      data: {
        name: input.name,
        icon: input.icon,
        color: input.color,
        creatorId,
        platformId,
        ...(wanted.onDefault ? { onDefault: true } : {}),
        ...(mapIds.length ? { maps: { create: mapIds.map((mapId) => ({ mapId })) } } : {}),
      },
      select: OUT_SELECT,
    });
    return present(layer);
  }),

  /** Renames a layer or changes its icon or colour. */
  update: protectedProcedure.input(updateLayerSchema).mutation(async ({ ctx, input }) => {
    const layer = await ownedLayer(ctx, input.id);
    const linked = input.mapIds
      ? await ctx.db.pinLayerMap.findMany({ where: { layerId: layer.id }, select: { mapId: true } })
      : [];
    const wanted = input.mapIds && splitMaps(input.mapIds);
    const mapIds =
      wanted &&
      (await checkLayerMaps(
        ctx.db,
        layer,
        wanted.custom,
        linked.map((l) => l.mapId),
      ));
    const updated = await ctx.db.pinLayer.update({
      where: { id: layer.id },
      data: {
        name: input.name,
        icon: input.icon,
        color: input.color,
        // Replace the links (an empty list = all maps again).
        ...(wanted && mapIds
          ? {
              onDefault: wanted.onDefault,
              maps: { deleteMany: {}, create: mapIds.map((mapId) => ({ mapId })) },
            }
          : {}),
      },
      select: OUT_SELECT,
    });
    return present(updated);
  }),

  /** Deletes a layer: its pins, hotspots and trails become regular ones again. */
  delete: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const layer = await ownedLayer(ctx, input.id);
      // The foreign keys set layerId to null on the pins, hotspots and trails.
      await ctx.db.pinLayer.delete({ where: { id: layer.id } });
      return { id: layer.id };
    }),
});
