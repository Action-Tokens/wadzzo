import { timingSafeEqual } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import type { Platform } from "@wadzzo/db";
import { db } from "@wadzzo/db/server";
import { isAppError } from "@wadzzo/errors";
import { getCurrentPlatform } from "@wadzzo/platform/server";

import { env } from "../../env";
import { entry } from "../assistant/catalogue";
import {
  cardFields,
  dropMadeUpFiles,
  keepOwnPictures,
  withPictureStandIns,
} from "../assistant/fields";
import { isOwnS3Url } from "@wadzzo/storage";
import { findActions } from "../assistant/find";
import {
  checkInput,
  inputShape,
  engineSession,
  mayUseEngine,
  runCatalogue,
} from "../assistant/run";
import { pageArea } from "@wadzzo/agent-contract";

/**
 * `POST /api/agent/act`: the task server's private doorway to the brand's own portal functions
 * (docs/assistant). It carries the shared `AGENT_ACTION_SECRET` and the id of the chat run it is
 * working on; everything runs as that chat's brand, with the portal's own checks. Changes are only
 * checked here: they run when the brand confirms them in the chat (`agent.confirm`).
 */

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const fail = (status: number, error: string) => json(status, { error });

const Body = z.discriminatedUnion("op", [
  z.object({ jobId: z.string().min(1), op: z.literal("find"), what: z.string().min(1).max(200) }),
  z.object({ jobId: z.string().min(1), op: z.literal("shape"), id: z.string().min(1) }),
  z.object({
    jobId: z.string().min(1),
    op: z.literal("run"),
    id: z.string().min(1),
    input: z.unknown(),
  }),
]);

const JobPayload = z.object({
  conversationId: z.string(),
  page: z.string().optional(),
  walletType: z.string().optional(),
});

function secretMatches(header: string | null, secret: string): boolean {
  const sent = Buffer.from(header?.match(/^Bearer (.+)$/)?.[1] ?? "");
  const want = Buffer.from(secret);
  return sent.length === want.length && timingSafeEqual(sent, want);
}

export async function agentAct(req: Request, platform: Platform): Promise<Response> {
  const secret = env.AGENT_ACTION_SECRET;
  if (!secret || secret.length < 32)
    return fail(503, "The assistant's actions aren't set up here.");
  if (!secretMatches(req.headers.get("authorization"), secret)) return fail(401, "Unauthorized.");

  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(400, "Bad request.");
  const ask = body.data;

  // The chat run must be live, belong to this platform, and be the brand's or its admin's.
  const job = await db.job.findUnique({
    where: { id: ask.jobId },
    select: { type: true, status: true, payload: true },
  });
  const payload = JobPayload.safeParse(job?.payload);
  if (job?.type !== "agent_run" || job.status !== "RUNNING" || !payload.success)
    return fail(403, "This chat isn't running.");
  const conversation = await db.agentConversation.findUnique({
    where: { id: payload.data.conversationId },
    select: { creatorId: true, userId: true, platformId: true },
  });
  if (conversation?.platformId !== platform.id) return fail(403, "Not this platform's chat.");
  if (!(await mayUseEngine(db, conversation)))
    return fail(403, "Only the brand, or an admin of its platform, can use this.");

  try {
    if (ask.op === "find") {
      const area = payload.data.page ? pageArea(payload.data.page) : undefined;
      return json(200, {
        actions: findActions(ask.what, area).map((e) => ({
          id: e.id,
          kind: e.kind,
          title: e.title,
          danger: Boolean(e.danger),
          ...(e.page ? { page: e.page } : {}),
        })),
      });
    }

    const e = entry(ask.id);
    if (!e) return fail(404, "That isn't one of the brand's actions.");
    if (ask.op === "shape") return json(200, { input: await inputShape(e.id) });

    if (e.kind === "change") {
      // The card's boxes, from the same input the portal's form uses.
      const fields = cardFields(await inputShape(e.id), e.value, e.skip);
      // Pictures come from the person's upload on the card, never from the AI.
      // A function that writes every key: start from what's there; the AI's empty keys don't count.
      const asked =
        e.startFrom && ask.input && typeof ask.input === "object" && !Array.isArray(ask.input)
          ? {
              ...(await e.startFrom(db, conversation.creatorId)),
              ...Object.fromEntries(
                Object.entries(ask.input).filter(([, v]) => v !== null && v !== undefined),
              ),
            }
          : ask.input;
      const own = dropMadeUpFiles(keepOwnPictures(fields, asked, isOwnS3Url), isOwnS3Url);
      const input = own.value;
      // Empty or wrong boxes are the chat's questions (docs/assistant, "Guided questions").
      const boxes = fields.filter((f) => f.kind !== "summary").map((f) => f.key);
      const problem = await checkInput(e.id, withPictureStandIns(fields, input), boxes);
      if (problem)
        return fail(
          400,
          own.dropped.length
            ? `${problem}. Made-up picture addresses were removed (${own.dropped.join(", ")}): ` +
                `the brand uploads it on the ${e.page ?? "portal"} page first, or use one they already uploaded.`
            : problem,
        );
      return json(200, {
        change: {
          id: e.id,
          title: e.title,
          danger: Boolean(e.danger),
          ...(e.wallet && { wallet: true }),
        },
        fields,
        input: input ?? null,
      });
    }

    // As the brand, also when an admin is chatting for it (docs/assistant).
    const session = await engineSession(db, conversation, payload.data.walletType);
    if (!session) return fail(403, "Only the brand itself can use this.");
    const problem = await checkInput(e.id, ask.input);
    if (problem) return fail(400, problem);
    const { data } = await runCatalogue(
      { db, platform, session, headers: req.headers } as never,
      e.id,
      ask.input,
      {
        allowChange: false,
      },
    );
    return json(200, { data: data ?? null });
  } catch (err) {
    // The portal's own refusals ("Item not found") help the AI; anything else stays private.
    if (isAppError(err)) return fail(400, err.message);
    if (err instanceof TRPCError && err.code !== "INTERNAL_SERVER_ERROR")
      return fail(400, err.message);
    console.error("[agent/act]", err);
    return fail(500, "Something went wrong.");
  }
}

export async function POST(req: Request): Promise<Response> {
  return agentAct(req, await getCurrentPlatform());
}
