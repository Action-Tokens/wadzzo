import { AppError, ErrorCodes } from "@wadzzo/errors";
import {
  cleanImportedStyle,
  MAP_TEMPLATES,
  newMapDoc,
  templateById,
  type MapDoc,
  type SanitizeOptions,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { logAudit } from "@wadzzo/platform/server";
import {
  clearLiveSchema,
  createMapSchema,
  listMapsSchema,
  mapIdInput,
  publishMapSchema,
  renameMapSchema,
  revertMapSchema,
  saveDraftSchema,
} from "@wadzzo/schemas/custom-map";
import { getBucketName, isOwnS3Url } from "@wadzzo/storage";
import type { AgentStep, MapStylePayload, MapStyleResult } from "@wadzzo/agent-contract";
import { z } from "zod";

import { getPlatformAdmin, resolveActingBrand } from "../../access";
import { editAccess, loadMapForEdit, resolveOwner, type MapCtx } from "../../lib/custom-map-access";
import { templateStyles } from "../../lib/mapbox-styles";
import { jobQueue } from "../../lib/jobs";
import { withAiQuota } from "../../server/ai/openai";
import { customMaps } from "../../server/custom-maps";
import { createTRPCRouter, protectedProcedure } from "../../trpc";

/**
 * Custom maps (docs/map-editor §6.1): `maps.custom.*`. Brands edit their own maps; platform admins
 * every map on their platform; root admins every map. Each procedure checks access through
 * lib/custom-map-access.ts.
 */

/** URLs allowed in styles besides Mapbox: our own bucket (uploaded GeoJSON, images). */
function sanitizeOptions(): SanitizeOptions {
  try {
    return { extraHosts: [`${getBucketName()}.s3.amazonaws.com`] };
  } catch {
    return {};
  }
}

const service = (ctx: MapCtx) => customMaps(ctx.db, sanitizeOptions());

type AuditCtx = Parameters<typeof logAudit>[0];

/** Admin changes to someone else's map go in the audit log. */
async function auditIfAdmin(
  ctx: MapCtx & AuditCtx,
  map: { id: string; platformId: string; viaAdmin: boolean },
  action: string,
  meta?: Record<string, string | number | boolean | null>,
) {
  if (!map.viaAdmin) return;
  await logAudit(ctx, {
    action: `customMap.${action}`,
    entityType: "CustomMap",
    entityId: map.id,
    targetPlatformId: map.platformId,
    meta,
  });
}

export const customMapRouter = createTRPCRouter({
  /** Starting points for a new map. */
  templates: protectedProcedure.query(() =>
    MAP_TEMPLATES.filter((t) => t.id !== "blank").map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      standard: t.standard,
      /** mapbox:// URL of the light style, for a Static Images preview. */
      preview: t.styles.light,
    })),
  ),

  /**
   * Maps without their documents. `owner`: "me" (default), "platform" (admins), a brand an
   * admin acts for, or "all" (admins: every map on the platform).
   */
  list: protectedProcedure.input(listMapsSchema.optional()).query(async ({ ctx, input }) => {
    const owner = input?.owner ?? "me";
    if (owner === "all") {
      if (!(await getPlatformAdmin(ctx)))
        throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
          message: "Only admins can see every map",
        });
      const platformId = ctx.platform.isRoot ? input?.platformId : ctx.platform.id;
      return service(ctx).summaries(platformId ? { platformId } : {});
    }
    return service(ctx).list(await resolveOwner(ctx, owner, input?.platformId));
  }),

  /**
   * The maps a brand's switcher and layer dialog offer (docs/map-editor P2, §7.1): the brand's
   * own maps (drafts too, so they can be opened) and its platform's published maps.
   */
  available: protectedProcedure
    .input(z.object({ creatorId: z.string().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input?.creatorId);
      const rows = await service(ctx).summaries({
        platformId: brand.platformId,
        OR: [{ creatorId: brand.creatorId }, { creatorId: null, publishedBy: { not: null } }],
      });
      return {
        mine: rows.filter((r) => r.creatorId === brand.creatorId),
        platform: rows.filter((r) => r.creatorId === null),
      };
    }),

  /** A map with its draft, for the editor. */
  get: protectedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return { ...(await service(ctx).get(map.id)), viaAdmin: map.viaAdmin };
  }),

  /** A new map from a template, a copy of another map, or an imported style. */
  create: protectedProcedure.input(createMapSchema).mutation(async ({ ctx, input }) => {
    const owner = await resolveOwner(ctx, input.owner, input.platformId);
    let doc: MapDoc;
    if (input.fromMapId) {
      const source = await loadMapForEdit(ctx, input.fromMapId);
      doc = (await service(ctx).get(source.id)).draft;
    } else if (input.importStyle !== undefined) {
      const style = cleanImportedStyle(input.importStyle as StyleSpecification);
      doc = newMapDoc("imported", { light: style, dark: structuredClone(style) });
    } else {
      const template = templateById(input.template);
      if (!template)
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Unknown template" });
      doc = newMapDoc(template.id, await templateStyles(template));
    }
    return service(ctx).create(owner, {
      name: input.name,
      description: input.description,
      doc,
      userId: ctx.session.user.id,
    });
  }),

  /** Name, description and whether a brand map is listed in the fan app's switcher. */
  rename: protectedProcedure.input(renameMapSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).rename(map.id, input);
  }),

  /** Autosave. A stale `rev` is RESOURCE_CONFLICT (reload, or overwrite with `force`). */
  saveDraft: protectedProcedure.input(saveDraftSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).saveDraft(map.id, { ...input, userId: ctx.session.user.id });
  }),

  /** Style errors in the saved draft; publishing is blocked while there are any. */
  validate: protectedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).validate(map.id);
  }),

  /** Publishes the saved draft as a new version (and makes it live when asked). */
  publish: protectedProcedure.input(publishMapSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    if (input.thumbnailUrl && !isOwnS3Url(input.thumbnailUrl))
      throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Upload the thumbnail first" });
    const maps = service(ctx);
    const result = await maps.publish(map.id, {
      note: input.note,
      thumbnailUrl: input.thumbnailUrl,
      userId: ctx.session.user.id,
    });
    if (input.setLive) await maps.setLive(map.id);
    await auditIfAdmin(ctx, map, "publish", {
      version: result.version,
      setLive: Boolean(input.setLive),
    });
    return { ...result, isLive: Boolean(input.setLive) };
  }),

  /** Makes a published map its owner's live map. */
  setLive: protectedProcedure.input(mapIdInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const result = await service(ctx).setLive(map.id);
    await auditIfAdmin(ctx, map, "setLive");
    return result;
  }),

  /** The owner goes back to the Default map (no live custom map). */
  clearLive: protectedProcedure.input(clearLiveSchema).mutation(async ({ ctx, input }) => {
    const owner = await resolveOwner(ctx, input.owner, input.platformId);
    return service(ctx).clearLive(owner);
  }),

  /** Takes a map off every viewer (it stays as a draft). */
  unpublish: protectedProcedure.input(mapIdInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const result = await service(ctx).unpublish(map.id);
    await auditIfAdmin(ctx, map, "unpublish");
    return result;
  }),

  versions: protectedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).versions(map.id);
  }),

  /** Copies a published version into the draft (doesn't publish it). */
  revert: protectedProcedure.input(revertMapSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).revert(map.id, input.version, ctx.session.user.id);
  }),

  /** What deleting would change, for the confirmation ("3 layers will show on all maps"). */
  deletePreview: protectedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).deletePreview(map.id);
  }),

  delete: protectedProcedure.input(mapIdInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const result = await service(ctx).remove(map.id);
    await auditIfAdmin(ctx, map, "delete");
    return result;
  }),

  /**
   * The editor's "Ask AI": queues a worker job that reads the map's saved draft and proposes
   * style edits for the light or dark style. Nothing is saved; the editor applies what the
   * person keeps. One of the person's daily AI generations.
   */
  aiEdit: protectedProcedure
    .input(
      z.object({
        id: z.string().min(1),
        theme: z.enum(["light", "dark"]),
        prompt: z.string().trim().min(1).max(2000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const map = await loadMapForEdit(ctx, input.id);
      return withAiQuota(ctx.session.user.id, "text", async () => {
        const payload: MapStylePayload = {
          mapId: map.id,
          theme: input.theme,
          prompt: input.prompt,
        };
        // The job is the asker's (platform maps have no brand); only they can read it back.
        return jobQueue(ctx.db).enqueue("map_style", ctx.session.user.id, payload, 1);
      });
    }),

  /** Progress of an "Ask AI" run, then its proposed edits. Only the person who asked sees it. */
  aiPoll: protectedProcedure
    .input(z.object({ jobId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const job = await jobQueue(ctx.db)
        .poll(input.jobId)
        .catch(() => null);
      if (!job || job.type !== "map_style" || job.creatorId !== ctx.session.user.id)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Job not found" });
      return {
        status: job.status,
        steps: (job.steps ?? []) as AgentStep[],
        result: job.status === "completed" ? (job.result as MapStyleResult) : null,
        error:
          job.status === "failed"
            ? "The AI couldn't finish that. Try again in a moment."
            : undefined,
      };
    }),

  /** Whether the caller may edit this map (the /pins "Edit map" button). */
  canEdit: protectedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await ctx.db.customMap.findUnique({
      where: { id: input.id },
      select: { platformId: true, creatorId: true },
    });
    return { canEdit: Boolean(map && (await editAccess(ctx, map))) };
  }),
});
