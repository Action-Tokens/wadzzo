import { z } from "zod";

import { MAP_LIMITS, TEMPLATE_IDS } from "@wadzzo/map-style";

/**
 * Inputs of the brand portal's custom map procedures (docs/map-editor §6.1). The draft document
 * itself is checked with `mapDocSchema` from @wadzzo/map-style (re-exported here).
 */
export { mapDocSchema } from "@wadzzo/map-style";

/** Whose maps: the caller's brand, the platform (admins), or a brand an admin acts for. */
export const mapOwnerSchema = z.union([
  z.literal("me"),
  z.literal("platform"),
  z.object({ creatorId: z.string().min(1) }),
]);
export type MapOwnerInput = z.infer<typeof mapOwnerSchema>;

export const mapIdInput = z.object({ id: z.string().min(1) });

const name = z.string().trim().min(1, "Give the map a name").max(MAP_LIMITS.nameLength);
const description = z.string().trim().max(MAP_LIMITS.descriptionLength);

export const listMapsSchema = z.object({
  owner: z.union([mapOwnerSchema, z.literal("all")]).default("me"),
  /** Root admins on the root deployment: which platform. */
  platformId: z.string().optional(),
});

export const createMapSchema = z.object({
  name,
  description: description.optional(),
  template: z.enum(TEMPLATE_IDS).exclude(["imported"]).default("wadzzo-3d"),
  owner: mapOwnerSchema.default("me"),
  platformId: z.string().optional(),
  /** Duplicate this map's draft instead of starting from the template. */
  fromMapId: z.string().optional(),
  /** Import (Advanced): a style JSON used for both themes, template "imported". */
  importStyle: z.unknown().optional(),
  /**
   * What the design is for (docs/layers, layer designs): a pin layer (the owner is the layer's
   * brand), or the owner's base look (shown when no designed layer is on).
   */
  for: z
    .union([z.object({ layerId: z.string().min(1) }), z.object({ base: z.literal(true) })])
    .optional(),
});

export const renameMapSchema = z.object({
  id: z.string().min(1),
  name: name.optional(),
  description: description.nullable().optional(),
  listed: z.boolean().optional(),
});

export const saveDraftSchema = z.object({
  id: z.string().min(1),
  rev: z.number().int().min(0),
  /** Checked against mapDocSchema and the size limits by the server. */
  doc: z.unknown(),
  /** Overwrite even if someone else saved since `rev`. */
  force: z.boolean().optional(),
});

export const publishMapSchema = z.object({
  id: z.string().min(1),
  note: z.string().trim().max(500).optional(),
  /** Uploaded first through the S3 router; must be one of our bucket's URLs. */
  thumbnailUrl: z.string().url().optional(),
  setLive: z.boolean().optional(),
});

export const clearLiveSchema = z.object({
  owner: mapOwnerSchema.default("me"),
  platformId: z.string().optional(),
});

export const revertMapSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().min(1),
});

/** The maps a layer shows on (docs/map-editor D6): empty = all maps. */
export const layerMapIdsSchema = z.array(z.string().min(1)).max(50);
