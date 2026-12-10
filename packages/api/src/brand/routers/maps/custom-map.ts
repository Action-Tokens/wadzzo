import { AppError, ErrorCodes } from "@wadzzo/errors";
import {
  cleanImportedStyle,
  MAP_TEMPLATES,
  MAX_PALETTE,
  MAX_PLAN_PARTS,
  newMapDoc,
  templateById,
  type MapDoc,
  type SanitizeOptions,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { logAudit } from "@wadzzo/platform/server";
import {
  createMapSchema,
  mapOwnerSchema,
  mapIdInput,
  publishMapSchema,
  renameMapSchema,
  revertMapSchema,
  saveDraftSchema,
} from "@wadzzo/schemas/custom-map";
import { getBucketName, isOwnS3Url } from "@wadzzo/storage";
import type { MapStylePayload } from "@wadzzo/agent-contract";
import { z } from "zod";

import { getPlatformAdmin, resolveActingBrand } from "../../access";
import {
  designOwner,
  editAccess,
  loadMapForEdit,
  resolveOwner,
  type MapCtx,
} from "../../lib/custom-map-access";
import { templateStyles } from "../../lib/mapbox-styles";
import { jobQueue } from "../../lib/jobs";
import { withAiJob } from "../../server/ai/run-ai";
import { isOwnMapStyleJob, mapAiState } from "../../lib/map-ai-state";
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

const aiRequestInput = z.object({
  id: z.string().min(1),
  theme: z.enum(["light", "dark"]),
  prompt: z.string().trim().min(1).max(2000),
  /** Earlier turns of the conversation (oldest first), for follow-ups like "a bit darker". */
  history: z
    .array(z.object({ prompt: z.string().max(600), summary: z.string().max(600) }))
    .max(4)
    .optional(),
  /** Colours to build the look from (hex). */
  palette: z
    .array(z.string().regex(/^#[0-9a-f]{6}$/i))
    .max(MAX_PALETTE)
    .optional(),
  /** Plan group names to limit the request to; none means the whole map. */
  scope: z.array(z.string().max(120)).max(40).optional(),
});

/** Longest picture (a data URL) the snapshot check takes; a 1024px JPEG is well under. */
const MAX_LOOK_IMAGE = 3_000_000;

/** The person's extra inputs for the worker, without empty lists. */
type Extras = Pick<MapStylePayload, "history" | "palette" | "scope">;
const extras = (input: Extras): Extras => ({
  ...(input.history?.length ? { history: input.history } : {}),
  ...(input.palette?.length ? { palette: input.palette } : {}),
  ...(input.scope?.length ? { scope: input.scope } : {}),
});

const planInput = z.object({
  summary: z.string().max(600),
  parts: z
    .array(
      z.object({
        id: z.string().max(20),
        title: z.string().trim().min(1).max(80),
        instruction: z.string().trim().min(1).max(600),
        groups: z.array(z.string().max(120)).max(40),
      }),
    )
    .min(1)
    .max(MAX_PLAN_PARTS),
});

/** A plan made in the last hour, by this person, for this map and theme. */
const PLAN_TTL_MS = 60 * 60_000;

/**
 * Checks a plan job may be run without using another generation: the caller's own finished
 * plan for the same map and theme, recent, and not run before. Returns the request it planned.
 */
async function usablePlan(
  ctx: MapCtx,
  userId: string,
  planJobId: string,
  mapId: string,
  theme: "light" | "dark",
): Promise<string> {
  const job = await ctx.db.job.findUnique({
    where: { id: planJobId },
    select: { type: true, creatorId: true, status: true, payload: true, createdAt: true },
  });
  const payload = job?.payload as MapStylePayload | undefined;
  if (
    !job ||
    job.type !== "map_style" ||
    job.creatorId !== userId ||
    job.status !== "SUCCEEDED" ||
    payload?.mode !== "plan" ||
    payload.mapId !== mapId ||
    payload.theme !== theme ||
    Date.now() - job.createdAt.getTime() > PLAN_TTL_MS
  )
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
      message: "That plan has expired. Ask again.",
    });
  const used = await ctx.db.job.findFirst({
    where: {
      type: "map_style",
      creatorId: userId,
      payload: { path: ["planJobId"], equals: planJobId },
    },
    select: { id: true },
  });
  if (used)
    throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
      message: "That plan has already been run. Ask again.",
    });
  return payload.prompt;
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

  /** The owner's base look (docs/layers, layer designs), to open or make it: its id, or null. */
  baseId: protectedProcedure
    .input(z.object({ owner: mapOwnerSchema, platformId: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const owner = await resolveOwner(ctx, input.owner, input.platformId);
      const row = await ctx.db.customMap.findFirst({
        where: {
          platformId: owner.platformId,
          creatorId: owner.creatorId,
          layerId: null,
          isLive: true,
        },
        select: { id: true },
      });
      return row?.id ?? null;
    }),

  /** A map with its draft, for the editor. */
  get: protectedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return { ...(await service(ctx).get(map.id)), viaAdmin: map.viaAdmin };
  }),

  /** A new map from a template, a copy of another map, or an imported style. */
  create: protectedProcedure.input(createMapSchema).mutation(async ({ ctx, input }) => {
    const owner = await designOwner(ctx, input);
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
      layerId: "layerId" in input.for ? input.for.layerId : undefined,
      base: "base" in input.for,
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

  /** Publishes the saved draft as a new version. */
  publish: protectedProcedure.input(publishMapSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    if (input.thumbnailUrl && !isOwnS3Url(input.thumbnailUrl))
      throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Upload the thumbnail first" });
    const result = await service(ctx).publish(map.id, {
      note: input.note,
      thumbnailUrl: input.thumbnailUrl,
      userId: ctx.session.user.id,
    });
    await auditIfAdmin(ctx, map, "publish", { version: result.version });
    return result;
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
  /**
   * Ask AI, step one for a request: plan it (the parts it splits into), for the person to review.
   * Uses one AI generation; running the plan (aiEdit with planJobId) doesn't use another.
   */
  aiPlan: protectedProcedure.input(aiRequestInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const who = { userId: ctx.session.user.id, creatorId: map.creatorId, mapId: map.id };
    return withAiJob(who, "map", "map.plan", async (ai) => {
      const payload: MapStylePayload = {
        mapId: map.id,
        theme: input.theme,
        prompt: input.prompt,
        mode: "plan",
        ...extras(input),
        ai,
      };
      return jobQueue(ctx.db).enqueue("map_style", ctx.session.user.id, payload, 1);
    });
  }),

  /**
   * Ask AI's edits: for a request on its own (one generation), or for a plan the person made with
   * aiPlan and reviewed (`planJobId` + the plan as they left it; free, once per plan).
   */
  aiEdit: protectedProcedure
    .input(
      aiRequestInput.extend({
        planJobId: z.string().min(1).optional(),
        plan: planInput.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const map = await loadMapForEdit(ctx, input.id);
      const userId = ctx.session.user.id;
      const who = { userId, creatorId: map.creatorId, mapId: map.id };
      if (input.planJobId && input.plan) {
        const prompt = await usablePlan(ctx, userId, input.planJobId, map.id, input.theme);
        // Running a reviewed plan doesn't use another free use.
        return withAiJob(
          who,
          "map",
          "map.edit",
          async (ai) => {
            const payload: MapStylePayload = {
              mapId: map.id,
              theme: input.theme,
              prompt,
              mode: "edit",
              plan: input.plan,
              planJobId: input.planJobId,
              ...extras(input),
              ai,
            };
            return jobQueue(ctx.db).enqueue("map_style", userId, payload, 1);
          },
          { free: true },
        );
      }
      return withAiJob(who, "map", "map.edit", async (ai) => {
        const payload: MapStylePayload = {
          mapId: map.id,
          theme: input.theme,
          prompt: input.prompt,
          ...extras(input),
          ai,
        };
        // The job is the asker's (platform maps have no brand); only they can read it back.
        return jobQueue(ctx.db).enqueue("map_style", userId, payload, 1);
      });
    }),

  /**
   * Ask AI's snapshot check: the AI looks at a picture of the previewed changes and says what
   * looks off, each with a follow-up request that would fix it. One generation.
   */
  aiLook: protectedProcedure
    .input(
      z.object({
        id: z.string().min(1),
        theme: z.enum(["light", "dark"]),
        prompt: z.string().trim().min(1).max(2000),
        image: z
          .string()
          .max(MAX_LOOK_IMAGE)
          .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const map = await loadMapForEdit(ctx, input.id);
      const who = { userId: ctx.session.user.id, creatorId: map.creatorId, mapId: map.id };
      return withAiJob(who, "map", "map.look", async (ai) => {
        const payload: MapStylePayload = {
          mapId: map.id,
          theme: input.theme,
          prompt: input.prompt,
          mode: "look",
          image: input.image,
          ai,
        };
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
      if (!job || !isOwnMapStyleJob(job, ctx.session.user.id))
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Job not found" });
      return mapAiState(job);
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
