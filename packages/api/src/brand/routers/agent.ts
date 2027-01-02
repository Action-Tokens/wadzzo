// server/routers/agent.ts
//
// The map agent (chat on the Pins map). The brand app owns who-may-do-what:
//
//  • every procedure first works out the brand it acts for (resolveActingBrand):
//    a brand acts for itself; an admin may act for a brand in their scope;
//  • conversations are per brand AND per person;
//  • the task server only ever gets that checked brand id, runs the agent
//    (read-only on brand data) and saves its answer and proposals;
//  • proposals change nothing until the person confirms, and are carried out
//    here (executeAction) after checking everything again.
import type { Prisma } from "@wadzzo/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { layerIdInput } from "@wadzzo/schemas/layer";
import { logAudit } from "@wadzzo/platform/server";

import { mayUseEngine } from "../assistant/run";
import { entry } from "../assistant/catalogue";
import { answerBlock } from "../assistant/answer";
import { suggestionsFor } from "../assistant/suggestions";

import type {
  AgentBlock,
  AgentRunPayload,
  AgentRunResult,
  AgentStep,
  ActionStatus,
  ProposedAction,
} from "@wadzzo/agent-contract";
import { jobQueue } from "../lib/jobs";
import { cancelJob } from "@wadzzo/jobs";
import { ActionEditsInput, executeAction, executeForBrands } from "../server/agent/actions";
import { withAiJob } from "../server/ai/run-ai";
import { brandsForChange, resolveActingBrand, resolveActingBrands } from "../access";
import { getHomeArea } from "../server/home-area";

import { createTRPCRouter, protectedProcedure } from "../trpc";
import { AppError, ErrorCodes, isAppError } from "@wadzzo/errors";
import { isKnownError } from "@wadzzo/errors/trpc";

type Ctx = Parameters<typeof resolveActingBrand>[0];

/** The brand to act for; omitted means the caller's own brand. */
const BrandInput = z.object({ creatorId: z.string().optional() });

/**
 * Every brand an admin has picked, when it is more than one (`creatorId` is the first: the
 * conversation is kept with it). Left out for one brand.
 */
const brandIdsInput = z.array(z.string()).min(2).max(2000).optional();

/** Where the brand is when they ask: the answer works for this page and layer. */
const RunInput = BrandInput.extend({
  brandIds: brandIdsInput,
  timeZone: z.string().max(60).optional(),
  /** The portal page the person is on (pathname), so the assistant knows where they are. */
  page: z.string().max(200).optional(),
  /** The map layer new things go in (docs/layers); null or left out = Regular. */
  layerId: layerIdInput,
});

/** What the worker needs to answer the newest message of a conversation (`agent_run`). */
async function runPayload(
  ctx: Ctx & { session: { user: { id: string; walletType?: string | null } } },
  brand: { creatorId: string; platformId: string },
  conversationId: string,
  input: z.infer<typeof RunInput>,
  ai: AgentRunPayload["ai"],
): Promise<AgentRunPayload> {
  if (input.brandIds) {
    const others = await resolveActingBrands(ctx, input.brandIds);
    return {
      conversationId,
      creatorId: brand.creatorId,
      platformId: brand.platformId,
      brandIds: [...new Set([brand.creatorId, ...others.map((b) => b.id)])],
      timeZone: input.timeZone,
      page: input.page,
      // A layer and the portal functions belong to one brand.
      layerId: null,
      engine: false,
      admin: true,
      ai,
    };
  }
  return {
    conversationId,
    creatorId: brand.creatorId,
    platformId: brand.platformId,
    timeZone: input.timeZone,
    page: input.page,
    layerId: input.layerId ?? null,
    // The brand's portal functions: the brand itself, or an admin of its platform (run as it).
    engine: await mayUseEngine(ctx.db, { userId: ctx.session.user.id, creatorId: brand.creatorId }),
    // An admin acting for the brand: no portal pages to send them to (docs/assistant).
    admin: ctx.session.user.id !== brand.creatorId,
    walletType: ctx.session.user.walletType ?? undefined,
    ai,
  };
}

/**
 * A change an admin made for a brand from the chat goes in the Audit Log, with the admin's id
 * (docs/assistant, "Admins acting for a brand"). The brand's own changes aren't logged here.
 */
async function logForBrand(
  ctx: Ctx & { platform: Parameters<typeof logAudit>[0]["platform"] },
  brand: { creatorId: string; platformId: string },
  actionId: string,
  proposed: ProposedAction,
  result: { id?: string },
) {
  if (ctx.session.user.id === brand.creatorId) return;
  const what = proposed.type === "run_action" ? proposed.action.id : proposed.type;
  await logAudit(ctx, {
    action: `assistant.${what}`,
    entityType: "Creator",
    entityId: brand.creatorId,
    targetPlatformId: brand.platformId,
    meta: { actionId, ...(result.id && { madeId: result.id }) },
  });
}

/** The brands a confirmed change is made for, each checked (not too many at once). */
async function severalBrands(ctx: Ctx, brandIds: string[]) {
  await resolveActingBrands(ctx, brandIds);
  return (await brandsForChange(ctx, brandIds)).map((b) => ({
    creatorId: b.id,
    platformId: b.platformId,
    name: b.name,
  }));
}

const MESSAGES_PER_CONVERSATION = 200;
const PIN_JOB_STALL_MS = 10 * 60_000;

async function mayActFor(ctx: Ctx, creatorId: string) {
  return resolveActingBrand(ctx, creatorId).then(
    () => true,
    () => false,
  );
}

/** The caller's own conversation for this brand (NOT_FOUND otherwise). */
async function ownConversation(ctx: Ctx, creatorId: string, id: string) {
  const conversation = await ctx.db.agentConversation.findFirst({
    where: { id, creatorId, userId: ctx.session.user.id },
    select: { id: true, title: true, platformId: true },
  });
  if (!conversation)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Conversation not found" });
  return conversation;
}

type MessageRow = {
  id: string;
  role: string;
  text: string;
  blocks: Prisma.JsonValue;
  steps: Prisma.JsonValue;
  createdAt: Date;
};

function toMessage(m: MessageRow) {
  return {
    id: m.id,
    role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
    text: m.text,
    blocks: (Array.isArray(m.blocks) ? m.blocks : []) as unknown as AgentBlock[],
    steps: (Array.isArray(m.steps) ? m.steps : []) as unknown as AgentStep[],
    createdAt: m.createdAt,
  };
}
export type AgentMessage = ReturnType<typeof toMessage>;

const messageSelect = {
  id: true,
  role: true,
  text: true,
  blocks: true,
  steps: true,
  createdAt: true,
} as const;

async function actionStates(ctx: Ctx, conversationId: string) {
  const rows = await ctx.db.agentAction.findMany({
    where: { conversationId },
    select: { id: true, status: true, result: true },
  });
  return Object.fromEntries(
    rows.map((a) => [
      a.id,
      {
        status: a.status as ActionStatus,
        result: a.result as {
          message?: string;
          pinJobId?: string;
          pinJobIds?: string[];
          id?: string;
          /** What the card held when confirmed (`edits`). */
          card?: { draft?: Record<string, unknown> };
        } | null,
      },
    ]),
  );
}

export const agentRouter = createTRPCRouter({
  /** Header info: which brand, its home area, and starter prompts. */
  overview: protectedProcedure
    .input(BrandInput.extend({ page: z.string().max(200).optional() }))
    .query(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input.creatorId);
      const [creator, home] = await Promise.all([
        ctx.db.creator.findUnique({
          where: { id: brand.creatorId },
          select: { name: true, profileUrl: true },
        }),
        getHomeArea(ctx.db, brand.creatorId),
      ]);
      const area = home?.name ?? "my area";
      return {
        brand: {
          id: brand.creatorId,
          name: creator?.name ?? "Brand",
          image: creator?.profileUrl ?? null,
        },
        homeArea: home ? { name: home.name, source: home.source, feature: home.feature } : null,
        suggestions: suggestionsFor(input.page, area),
      };
    }),

  conversations: protectedProcedure.input(BrandInput).query(async ({ ctx, input }) => {
    const { creatorId } = await resolveActingBrand(ctx, input.creatorId);
    return ctx.db.agentConversation.findMany({
      where: { creatorId, userId: ctx.session.user.id },
      orderBy: { updatedAt: "desc" },
      take: 40,
      select: { id: true, title: true, updatedAt: true },
    });
  }),

  conversation: protectedProcedure
    .input(BrandInput.extend({ id: z.string() }))
    .query(async ({ ctx, input }) => {
      const { creatorId } = await resolveActingBrand(ctx, input.creatorId);
      const conversation = await ownConversation(ctx, creatorId, input.id);
      const [rows, actions] = await Promise.all([
        ctx.db.agentMessage.findMany({
          where: { conversationId: conversation.id },
          orderBy: { createdAt: "desc" },
          take: MESSAGES_PER_CONVERSATION,
          select: messageSelect,
        }),
        actionStates(ctx, conversation.id),
      ]);
      return {
        id: conversation.id,
        title: conversation.title,
        messages: rows.reverse().map(toMessage),
        actions,
      };
    }),

  deleteConversation: protectedProcedure
    .input(BrandInput.extend({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { creatorId } = await resolveActingBrand(ctx, input.creatorId);
      await ownConversation(ctx, creatorId, input.id);
      await ctx.db.agentConversation.delete({ where: { id: input.id } });
      return { ok: true };
    }),

  /**
   * Sends a message (starting a conversation if needed) and starts the agent.
   * `answer` records which options the person tapped on a question card.
   */
  send: protectedProcedure
    .input(
      RunInput.extend({
        conversationId: z.string().optional(),
        text: z.string().trim().min(1).max(2000),
        answer: z
          .object({
            messageId: z.string(),
            blockId: z.string(),
            labels: z.array(z.string().max(200)).max(20),
          })
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input.creatorId);
      // Each question runs on the brand's own key, else one of its free daily uses (admins use
      // the platform's keys, unlimited).
      const who = { userId: ctx.session.user.id, creatorId: brand.creatorId };
      return withAiJob(who, "text", "agent.run", async (ai) => {
        const conversation = input.conversationId
          ? await ownConversation(ctx, brand.creatorId, input.conversationId)
          : await ctx.db.agentConversation.create({
              data: {
                creatorId: brand.creatorId,
                platformId: brand.platformId,
                userId: ctx.session.user.id,
                title: input.text.slice(0, 80),
              },
              select: { id: true, title: true, platformId: true },
            });

        if (input.answer) await markAnswered(ctx, conversation.id, input.answer);

        const userMessage = await ctx.db.agentMessage.create({
          data: {
            conversationId: conversation.id,
            role: "user",
            text: input.text,
          },
          select: messageSelect,
        });
        await ctx.db.agentConversation.update({
          where: { id: conversation.id },
          data: { updatedAt: new Date() },
        });

        const payload = await runPayload(ctx, brand, conversation.id, input, ai);
        // One attempt: the person can simply ask again, and a retry could answer twice.
        const { jobId } = await jobQueue(ctx.db).enqueue("agent_run", brand.creatorId, payload, 1);
        return {
          conversationId: conversation.id,
          jobId,
          userMessage: toMessage(userMessage),
        };
      });
    }),

  /**
   * The chat's Stop (docs/assistant, "Stop, Regenerate, Copy"): ends a running answer at once and
   * saves "Stopped." in its place; the worker sees it and ends without saving. An answer that
   * already finished is left as it is (`stopped: false`).
   */
  stop: protectedProcedure
    .input(BrandInput.extend({ jobId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input.creatorId);
      const job = await ctx.db.job.findFirst({
        where: { id: input.jobId, type: "agent_run", creatorId: brand.creatorId },
        select: { payload: true },
      });
      const conversationId = (job?.payload as { conversationId?: unknown } | null)?.conversationId;
      if (!job || typeof conversationId !== "string")
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Job not found" });
      await ownConversation(ctx, brand.creatorId, conversationId);
      if (!(await cancelJob(ctx.db, input.jobId))) return { stopped: false, message: null };
      const row = await ctx.db.agentMessage.create({
        data: { conversationId, role: "assistant", text: "Stopped." },
        select: messageSelect,
      });
      await ctx.db.agentConversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
      });
      return { stopped: true, message: toMessage(row) };
    }),

  /**
   * The chat's Regenerate: asks again for the brand's last message. The newest answer is
   * removed and its waiting changes cancelled, so the new answer takes its place. One AI use,
   * like sending.
   */
  regenerate: protectedProcedure
    .input(
      RunInput.extend({
        conversationId: z.string(),
        /** The answer the brand asked again for: refused when the chat has moved on (another tab). */
        messageId: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input.creatorId);
      const conversation = await ownConversation(ctx, brand.creatorId, input.conversationId);
      const busy = await ctx.db.job.findFirst({
        where: {
          type: "agent_run",
          status: { in: ["QUEUED", "RUNNING"] },
          payload: { path: ["conversationId"], equals: conversation.id },
        },
        select: { id: true },
      });
      if (busy)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "Wait for the answer to finish first.",
        });
      const newest = await ctx.db.agentMessage.findFirst({
        where: { conversationId: conversation.id },
        orderBy: { createdAt: "desc" },
        select: { id: true, role: true, blocks: true },
      });
      if (newest?.role !== "assistant")
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "There's no answer to ask again for.",
        });
      if (newest.id !== input.messageId)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "The chat has changed since. Please look at the newest answer first.",
        });
      const actionIds = (Array.isArray(newest.blocks) ? newest.blocks : []).flatMap((b) =>
        b && typeof b === "object" && "actionId" in b && typeof b.actionId === "string"
          ? [b.actionId]
          : [],
      );
      // Its change already confirmed: the card would be lost and the change made again.
      const confirmed = await ctx.db.agentAction.count({
        where: {
          id: { in: actionIds },
          conversationId: conversation.id,
          status: { notIn: ["pending", "cancelled"] },
        },
      });
      if (confirmed)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "This answer's change was already confirmed, so it can't be asked again.",
        });
      const who = { userId: ctx.session.user.id, creatorId: brand.creatorId };
      return withAiJob(who, "text", "agent.run", async (ai) => {
        await ctx.db.$transaction([
          ctx.db.agentAction.updateMany({
            where: { id: { in: actionIds }, conversationId: conversation.id, status: "pending" },
            data: { status: "cancelled" },
          }),
          ctx.db.agentMessage.delete({ where: { id: newest.id } }),
        ]);
        const payload = await runPayload(ctx, brand, conversation.id, input, ai);
        const { jobId } = await jobQueue(ctx.db).enqueue("agent_run", brand.creatorId, payload, 1);
        return { jobId, removedMessageId: newest.id };
      });
    }),

  /**
   * Live progress of a run: its steps while it works, then the saved answer.
   * Only someone who may act for the job's brand sees it.
   */
  poll: protectedProcedure.input(z.object({ jobId: z.string() })).query(async ({ ctx, input }) => {
    const job = await jobQueue(ctx.db)
      .poll(input.jobId)
      .catch(() => null);
    if (!job || !(await mayActFor(ctx, job.creatorId)))
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Job not found" });

    const steps = (job.steps ?? []) as AgentStep[];
    if (job.status !== "completed") {
      return {
        status: job.status,
        steps,
        error:
          job.status === "failed" ? "The assistant couldn't finish. Please try again." : undefined,
        message: null,
      };
    }
    const { messageId } = (job.result ?? {}) as Partial<
      Extract<AgentRunResult, { messageId: string }>
    >;
    const row = messageId
      ? await ctx.db.agentMessage.findFirst({
          where: {
            id: messageId,
            conversation: {
              creatorId: job.creatorId,
              userId: ctx.session.user.id,
            },
          },
          select: messageSelect,
        })
      : null;
    return {
      status: job.status,
      steps,
      error: undefined,
      message: row ? toMessage(row) : null,
    };
  }),

  /** Carries out a proposal the person confirmed (once), with their edits from the card. */
  confirm: protectedProcedure
    .input(
      BrandInput.extend({
        actionId: z.string(),
        edits: ActionEditsInput.optional(),
        /** The map layer the brand is in (docs/layers); new drops go in it. */
        layerId: layerIdInput,
        /** Make one for each of these brands (an admin with several picked). */
        brandIds: brandIdsInput,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input.creatorId);
      // Checked before the proposal is claimed: every brand, or nothing happens.
      const several = input.brandIds && (await severalBrands(ctx, input.brandIds));
      const action = await ctx.db.agentAction.findFirst({
        where: {
          id: input.actionId,
          creatorId: brand.creatorId,
          conversation: { userId: ctx.session.user.id },
        },
        select: { id: true, payload: true },
      });
      if (!action)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Proposal not found" });

      // Claim it: only a pending proposal runs, and only once.
      const { count } = await ctx.db.agentAction.updateMany({
        where: { id: action.id, status: "pending" },
        data: { status: "running" },
      });
      if (count === 0)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "This proposal was already handled",
        });

      try {
        const proposed = action.payload as unknown as ProposedAction;
        const { made, ...result } = several
          ? await executeForBrands(ctx.db, several, proposed, input.edits)
          : {
              ...(await executeAction(
                ctx.db,
                brand,
                proposed,
                input.edits,
                input.layerId ?? null,
                ctx,
              )),
              made: [brand],
            };
        await ctx.db.agentAction.update({
          where: { id: action.id },
          // `card`: what the card held when confirmed, so it shows that after a reload.
          data: {
            status: "done",
            result: {
              ...result,
              ...(input.edits && { card: input.edits }),
            } as Prisma.InputJsonValue,
          },
        });
        for (const b of made) await logForBrand(ctx, b, action.id, proposed, result);
        return { status: "done" as const, ...result };
      } catch (err) {
        const message = isKnownError(err)
          ? err.message
          : "Couldn't complete this change. Please try again.";
        // A rejected input can be fixed on the card and retried; anything else stays failed.
        const retryable =
          (err instanceof TRPCError && err.code === "BAD_REQUEST") ||
          (isAppError(err) && err.status === 400);
        await ctx.db.agentAction.update({
          where: { id: action.id },
          data: {
            status: retryable ? "pending" : "failed",
            result: { message },
          },
        });
        if (isKnownError(err)) throw err;
        console.error("[agent.confirm]", err);
        throw new AppError(ErrorCodes.INTERNAL);
      }
    }),

  /**
   * A wallet change (a catalogue entry marked `wallet`) the card ran in the brand's browser, with
   * the form's own routine, reported back. Only a pending one of the caller's own brand, by the
   * brand itself; not done (the wallet didn't sign): the card stays open with the reason.
   */
  finishInBrowser: protectedProcedure
    .input(
      BrandInput.extend({
        actionId: z.string(),
        ok: z.boolean(),
        message: z.string().trim().min(1).max(300),
        /** What it made (a store item's id), for the card's link. */
        id: z.string().max(100).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input.creatorId);
      // The brand's own wallet only: an admin's is made on the server, the platform paying.
      if (
        ctx.session.user.id !== brand.creatorId ||
        !(await mayUseEngine(ctx.db, { userId: ctx.session.user.id, creatorId: brand.creatorId }))
      )
        throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
          message: "Only the brand itself can finish this.",
        });
      const action = await ctx.db.agentAction.findFirst({
        where: {
          id: input.actionId,
          creatorId: brand.creatorId,
          conversation: { userId: ctx.session.user.id },
        },
        select: { id: true, payload: true },
      });
      if (!action)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Proposal not found" });
      const proposed = action.payload as unknown as ProposedAction;
      // The catalogue decides, not the stored proposal.
      if (proposed.type !== "run_action" || !entry(proposed.action.id)?.wallet)
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "Only a change your wallet signs is finished in the browser.",
        });
      const result = { message: input.message, ...(input.id && { id: input.id }) };
      const { count } = await ctx.db.agentAction.updateMany({
        where: { id: action.id, status: "pending" },
        data: input.ok ? { status: "done", result } : { result },
      });
      if (count === 0)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "This proposal was already handled",
        });
      return { status: input.ok ? ("done" as const) : ("pending" as const), ...result };
    }),

  cancel: protectedProcedure
    .input(BrandInput.extend({ actionId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const brand = await resolveActingBrand(ctx, input.creatorId);
      const { count } = await ctx.db.agentAction.updateMany({
        where: {
          id: input.actionId,
          creatorId: brand.creatorId,
          status: "pending",
          conversation: { userId: ctx.session.user.id },
        },
        data: { status: "cancelled" },
      });
      if (count === 0)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "This proposal was already handled",
        });
      return { status: "cancelled" as const };
    }),

  /** Progress of a bulk pin creation started by a confirmed proposal (one job per brand). */
  pinJob: protectedProcedure
    .input(z.object({ jobId: z.union([z.string(), z.array(z.string()).min(1).max(50)]) }))
    .query(async ({ ctx, input }) => {
      const ids = [...new Set([input.jobId].flat())];
      const jobs = await ctx.db.locationGroupJob.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          creatorId: true,
          status: true,
          total: true,
          completed: true,
          log: true,
          error: true,
          updatedAt: true,
        },
      });
      const owners = [...new Set(jobs.map((j) => j.creatorId))];
      const allowed =
        jobs.length === ids.length &&
        (owners.length === 1
          ? await mayActFor(ctx, owners[0]!)
          : await resolveActingBrands(ctx, owners).then(
              () => true,
              () => false,
            ));
      if (!allowed) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Job not found" });
      const each = jobs.map(jobProgress);
      const has = (status: (typeof each)[number]["status"]) =>
        each.some((j) => j.status === status);
      return {
        status: has("processing")
          ? ("processing" as const)
          : has("pending")
            ? ("pending" as const)
            : has("failed")
              ? ("failed" as const)
              : ("completed" as const),
        total: each.reduce((n, j) => n + j.total, 0),
        completed: each.reduce((n, j) => n + j.completed, 0),
        failed: each.flatMap((j) => j.failed),
        error: each.find((j) => j.error)?.error ?? null,
      };
    }),
});

/** One bulk pin job, as the chat shows it. */
function jobProgress(job: {
  status: string;
  total: number;
  completed: number;
  log: Prisma.JsonValue;
  error: string | null;
  updatedAt: Date;
}) {
  const log = (Array.isArray(job.log) ? job.log : []) as {
    title: string;
    status: "ok" | "error";
  }[];
  // No progress for this long means the task server lost it (e.g. it restarted).
  const stalled =
    (job.status === "pending" || job.status === "processing") &&
    Date.now() - job.updatedAt.getTime() > PIN_JOB_STALL_MS;
  return {
    status: stalled
      ? ("failed" as const)
      : (job.status as "pending" | "processing" | "completed" | "failed"),
    total: job.total,
    completed: job.completed,
    failed: log.filter((l) => l?.status === "error").map((l) => l.title),
    error: stalled
      ? "Pin creation stopped responding. The pins created so far are on the map; ask again for the rest."
      : job.error,
  };
}

/** Records the options picked on a question card, so it shows as answered. */
async function markAnswered(
  ctx: Ctx,
  conversationId: string,
  answer: { messageId: string; blockId: string; labels: string[] },
) {
  const message = await ctx.db.agentMessage.findFirst({
    where: { id: answer.messageId, conversationId, role: "assistant" },
    select: { blocks: true },
  });
  if (!message || !Array.isArray(message.blocks)) return;
  const blocks = (message.blocks as unknown as AgentBlock[]).map((b) =>
    b.id === answer.blockId ? answerBlock(b, answer.labels) : b,
  );
  await ctx.db.agentMessage.update({
    where: { id: answer.messageId },
    data: { blocks: blocks as unknown as Prisma.InputJsonValue },
  });
}
