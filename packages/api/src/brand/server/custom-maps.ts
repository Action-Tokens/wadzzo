// Custom maps (docs/map-editor): drafts, publishing, the live map and version history. Plain
// reads and writes on `CustomMap` / `CustomMapVersion`; who may touch which map is checked by the
// router (brand/lib/custom-map-access.ts) before these run.

import { Prisma, type Db } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import {
  buildMap,
  MAP_LIMITS,
  mapDocSchema,
  sanitizeDoc,
  validateDoc,
  type MapDoc,
  type SanitizeOptions,
  type TemplateId,
} from "@wadzzo/map-style";

import type { MapOwner } from "../lib/custom-map-access";

const ownerWhere = (o: MapOwner) => ({ platformId: o.platformId, creatorId: o.creatorId });

const invalid = (message: string, details?: Record<string, unknown>) =>
  new AppError(ErrorCodes.VALIDATION_FAILED, { message, details });

/** Parses and sanitizes a doc; throws VALIDATION_FAILED listing what blocks saving it. */
export function checkDoc(value: unknown, opts: SanitizeOptions): MapDoc {
  const parsed = mapDocSchema.safeParse(value);
  if (!parsed.success)
    throw invalid("The map document isn't valid", { issues: parsed.error.issues.slice(0, 20) });
  const { doc, problems } = sanitizeDoc(parsed.data, opts);
  if (problems.length)
    throw invalid(
      problems[0]!.message + (problems.length > 1 ? ` (+${problems.length - 1} more)` : ""),
      {
        problems,
      },
    );
  return doc;
}

/** Trimmed text, or null when there's none. */
const emptyToNull = (s: string | null | undefined) => {
  const t = s?.trim();
  return t === undefined || t === "" ? null : t;
};

export function customMaps(db: Db, opts: SanitizeOptions = {}) {
  async function find(id: string) {
    const row = await db.customMap.findUnique({ where: { id } });
    if (!row) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Map not found" });
    return row;
  }

  async function assertRoom(owner: MapOwner) {
    const count = await db.customMap.count({ where: ownerWhere(owner) });
    const limit = owner.creatorId ? MAP_LIMITS.mapsPerBrand : MAP_LIMITS.mapsPerPlatform;
    if (count >= limit)
      throw invalid(`You can have up to ${limit} maps. Delete one you no longer use first.`);
  }

  return {
    find,

    async get(id: string) {
      const row = await find(id);
      const layer = row.layerId
        ? await db.pinLayer.findUnique({
            where: { id: row.layerId },
            select: { id: true, name: true },
          })
        : null;
      return {
        /** The layer this design belongs to; null for the base look or an older map. */
        layer: layer ? { id: layer.id, name: layer.name } : null,
        /** The owner's base look: no layer, and live. */
        isBase: !row.layerId && row.isLive,
        id: row.id,
        platformId: row.platformId,
        creatorId: row.creatorId,
        name: row.name,
        description: row.description,
        template: row.template as TemplateId,
        listed: row.listed,
        isLive: row.isLive,
        draft: row.draft as unknown as MapDoc,
        draftRev: row.draftRev,
        draftUpdatedAt: row.draftUpdatedAt,
        publishedVersion: row.publishedVersion,
        publishedAt: row.publishedAt,
        published: row.published !== null,
        thumbnailUrl: row.thumbnailUrl,
      };
    },

    /**
     * A new map. With `layerId` it is that layer's design (one per layer); with `base` it is the
     * owner's base look, its live map (one per owner).
     */
    async create(
      owner: MapOwner,
      input: {
        name: string;
        description?: string;
        doc: MapDoc;
        userId: string;
        layerId?: string;
        base?: boolean;
      },
    ) {
      await assertRoom(owner);
      if (input.layerId && (await db.customMap.count({ where: { layerId: input.layerId } })))
        throw invalid("This layer already has a map design");
      if (input.base && (await db.customMap.count({ where: { ...ownerWhere(owner), isLive: true } })))
        throw invalid("You already have a base look");
      const doc = checkDoc(input.doc, opts);
      return db.customMap.create({
        data: {
          ...ownerWhere(owner),
          layerId: input.layerId ?? null,
          isLive: Boolean(input.base),
          name: input.name.trim(),
          description: emptyToNull(input.description),
          template: doc.template,
          draft: doc as unknown as Prisma.InputJsonValue,
          draftUpdatedBy: input.userId,
        },
        select: { id: true },
      });
    },

    async rename(
      id: string,
      input: { name?: string; description?: string | null; listed?: boolean },
    ) {
      return db.customMap.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined
            ? { description: emptyToNull(input.description) }
            : {}),
          ...(input.listed !== undefined ? { listed: input.listed } : {}),
        },
        select: { id: true, name: true, description: true, listed: true },
      });
    },

    /**
     * Saves the draft if nobody else saved since `rev` (or `force`). Returns the new rev; a stale
     * rev is RESOURCE_CONFLICT and the editor offers reload / overwrite.
     */
    async saveDraft(
      id: string,
      input: { rev: number; doc: unknown; force?: boolean; userId: string },
    ) {
      const doc = checkDoc(input.doc, opts);
      const res = await db.customMap.updateMany({
        where: { id, ...(input.force ? {} : { draftRev: input.rev }) },
        data: {
          draft: doc as unknown as Prisma.InputJsonValue,
          template: doc.template,
          draftRev: { increment: 1 },
          draftUpdatedAt: new Date(),
          draftUpdatedBy: input.userId,
        },
      });
      const row = await db.customMap.findUnique({ where: { id }, select: { draftRev: true } });
      if (!row) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Map not found" });
      if (res.count === 0)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "Someone else saved this map since you opened it",
          details: { rev: row.draftRev },
        });
      return { rev: row.draftRev };
    },

    /** Spec errors in the draft (both themes, drawn content included). */
    async validate(id: string) {
      const row = await find(id);
      const parsed = mapDocSchema.safeParse(row.draft);
      if (!parsed.success)
        return {
          errors: [
            { theme: "light" as const, path: "", message: "The draft isn't a valid map document" },
          ],
        };
      return { errors: validateDoc(parsed.data) };
    },

    /**
     * Publishes the draft: validate, build both themes, then in one transaction store the build,
     * bump the version, keep a CustomMapVersion and prune the oldest beyond the limit.
     */
    async publish(id: string, input: { note?: string; thumbnailUrl?: string; userId: string }) {
      const row = await find(id);
      const doc = checkDoc(row.draft, opts);
      const errors = validateDoc(doc);
      if (errors.length)
        throw invalid(
          `Fix ${errors.length} style error${errors.length === 1 ? "" : "s"} before publishing`,
          { errors: errors.slice(0, 50) },
        );
      const built = buildMap(doc);
      return db.$transaction(async (tx) => {
        const updated = await tx.customMap.update({
          where: { id },
          data: {
            published: built as unknown as Prisma.InputJsonValue,
            publishedVersion: { increment: 1 },
            publishedAt: new Date(),
            publishedBy: input.userId,
            ...(input.thumbnailUrl ? { thumbnailUrl: input.thumbnailUrl } : {}),
          },
          select: { publishedVersion: true },
        });
        const version = updated.publishedVersion;
        await tx.customMapVersion.create({
          data: {
            mapId: id,
            version,
            doc: doc as unknown as Prisma.InputJsonValue,
            built: built as unknown as Prisma.InputJsonValue,
            note: emptyToNull(input.note),
            publishedBy: input.userId,
          },
        });
        // The newest versions are kept, so the live (current) one always is.
        await tx.customMapVersion.deleteMany({
          where: { mapId: id, version: { lte: version - MAP_LIMITS.versionsKept } },
        });
        return { version };
      });
    },

    /**
     * Takes a map off viewers. A base look stays the base look (live): unpublished, it just shows
     * nothing until it's published again.
     */
    async unpublish(id: string) {
      await db.customMap.update({
        where: { id },
        data: { published: Prisma.DbNull, publishedBy: null },
      });
      return { id };
    },

    versions(id: string) {
      return db.customMapVersion.findMany({
        where: { mapId: id },
        select: { version: true, note: true, publishedBy: true, createdAt: true },
        orderBy: { version: "desc" },
      });
    },

    /** Copies a published version back into the draft (it isn't published). */
    async revert(id: string, version: number, userId: string) {
      const v = await db.customMapVersion.findUnique({
        where: { mapId_version: { mapId: id, version } },
        select: { doc: true },
      });
      if (!v) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Version not found" });
      const updated = await db.customMap.update({
        where: { id },
        data: {
          draft: v.doc as Prisma.InputJsonValue,
          draftRev: { increment: 1 },
          draftUpdatedAt: new Date(),
          draftUpdatedBy: userId,
        },
        select: { draftRev: true },
      });
      return { rev: updated.draftRev };
    },

    /** Deletes a map. */
    async remove(id: string) {
      await db.customMap.delete({ where: { id } });
      return { id };
    },
  };
}
