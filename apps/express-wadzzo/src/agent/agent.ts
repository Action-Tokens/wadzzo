// src/agent/agent.ts
//
// One run of the map agent: read the conversation, let the model call tools
// (each shown live as a progress step) until it answers or asks a question,
// then save the answer with its cards and proposals.

import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from "@langchain/core/messages";
import { chatModel, jobAi, type AiConfig, type JobAiRoute } from "@wadzzo/ai";
import { AppError, ErrorCodes, isAppError } from "@wadzzo/errors";
import { db } from "../lib/db";
import { logger } from "../lib/logger";
import {
  pageArea,
  type AgentBlock,
  type AgentRunPayload,
  type AgentRunResult,
} from "@wadzzo/agent-contract";
import { loadBrands, loadBrandContext, loadLayer } from "./context";
import { AGENT_MODEL } from "./model";
import { systemPrompt } from "./prompt";
import { Run, StoppedError, type ResultSet } from "./run";
import { loadHistory, saveAnswer, withoutCardNotes } from "./store";
import { agentTools } from "./tools";
import { type AgentTool, toLangChain } from "./tools/define";

/** Model ↔ tool round trips per message. Plenty for search → show → propose chains. */
const MAX_ROUNDS = 10;

function textOf(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content))
    return content
      .map((b) => (typeof b === "string" ? b : ((b as { text?: string }).text ?? "")))
      .join("")
      .trim();
  return "";
}

/** Earlier cards become result sets again, so "pin those parks" works on the next message. */
function restoreResults(run: Run, blocks: AgentBlock[]) {
  for (const b of blocks) {
    let set: ResultSet | null = null;
    switch (b.kind) {
      case "places":
        set = { kind: "places", title: b.title, items: b.items, area: b.area };
        break;
      case "pins":
      case "hotspots":
      case "events":
      case "announcements":
        set = { kind: b.kind, title: b.title, items: b.items } as ResultSet;
        break;
    }
    if (set) run.results.set(b.id, set);
  }
}

export function validatePayload(p: unknown): AgentRunPayload {
  const o = p as Partial<AgentRunPayload> | null;
  if (
    !o ||
    typeof o.conversationId !== "string" ||
    typeof o.creatorId !== "string" ||
    typeof o.platformId !== "string"
  ) {
    throw new Error("agent_run payload needs conversationId, creatorId and platformId");
  }
  return {
    conversationId: o.conversationId,
    creatorId: o.creatorId,
    platformId: o.platformId,
    timeZone: validZone(o.timeZone),
    ai: validRoute(o.ai),
    ...(typeof o.page === "string" && { page: o.page }),
    // null: Regular drops; left out: an older job that didn't say.
    ...((typeof o.layerId === "string" || o.layerId === null) && { layerId: o.layerId }),
    // The brand's portal functions only on a real yes (docs/assistant).
    engine: o.engine === true,
    admin: o.admin === true,
    // Several brands only for an admin, and always with the conversation's own brand.
    ...(o.admin === true &&
      Array.isArray(o.brandIds) &&
      o.brandIds.length > 1 &&
      o.brandIds.every((id) => typeof id === "string") &&
      o.brandIds.includes(o.creatorId) && { brandIds: o.brandIds }),
    ...(typeof o.walletType === "string" && { walletType: o.walletType }),
  };
}

/** The job's AI route, if it has a well-formed one (jobs queued before routes have none). */
function validRoute(r: unknown): AgentRunPayload["ai"] {
  const o = r as Partial<NonNullable<AgentRunPayload["ai"]>> | null | undefined;
  if (
    !o ||
    (o.source !== "brand" && o.source !== "platform") ||
    (o.provider !== "openai" && o.provider !== "gemini") ||
    typeof o.model !== "string" ||
    typeof o.isAdmin !== "boolean" ||
    typeof o.userId !== "string"
  )
    return undefined;
  return {
    source: o.source,
    provider: o.provider,
    model: o.model,
    isAdmin: o.isAdmin,
    userId: o.userId,
    creatorId: typeof o.creatorId === "string" ? o.creatorId : null,
  };
}

function validZone(tz: unknown): string | undefined {
  if (typeof tz !== "string" || tz.length > 60) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

export async function runAgent(jobId: string, payload: AgentRunPayload): Promise<AgentRunResult> {
  const [brand, brands] = await Promise.all([
    loadBrandContext(payload.creatorId, payload.platformId),
    loadBrands(payload.brandIds),
  ]);
  // The layer the brand is working in; one that's gone or not the brand's means Regular.
  const layer = await loadLayer(
    payload.creatorId,
    typeof payload.layerId === "string" ? payload.layerId : null,
  );
  const page = typeof payload.page === "string" ? payload.page.slice(0, 200) : undefined;
  const run = new Run(jobId, brand, payload.conversationId, {
    engine: payload.engine === true,
    admin: payload.admin === true,
    brands,
    page,
    layerId: layer?.id ?? null,
    timeZone: payload.timeZone,
  });
  // The brand's portal functions only when the brand itself is chatting (docs/assistant).
  const offered = agentTools(run.options.engine, {
    admin: run.options.admin,
    several: run.several,
  });
  const byName = new Map(offered.map((t) => [t.name, t]));
  const reading = run.step("Understanding your request…");

  const { turns, earlierBlocks } = await loadHistory(payload.conversationId, payload.creatorId);
  restoreResults(run, earlierBlocks);

  const messages: BaseMessage[] = [
    new SystemMessage(
      systemPrompt(brand, payload.timeZone, {
        area: page ? pageArea(page) : "map",
        layer,
        engine: run.options.engine,
        admin: run.options.admin,
        brands: run.several ? brands : undefined,
      }),
    ),
    ...turns.map((t) => (t.role === "user" ? new HumanMessage(t.text) : new AIMessage(t.text))),
  ];
  // The key and model the brand app routed this run to (the brand's own key, else the
  // platform's); runs queued before routes existed use the platform's default.
  const route: JobAiRoute = payload.ai ?? {
    source: "platform",
    provider: "openai",
    model: AGENT_MODEL,
    isAdmin: true,
    userId: payload.creatorId,
    creatorId: payload.creatorId,
  };
  const ai = jobAi(
    db,
    { slot: "text", operation: "agent.run", jobId, platformId: payload.platformId },
    route,
  );
  const tools = offered.map(toLangChain);
  const withTools = (cfg: AiConfig & Parameters<typeof chatModel>[0]) => {
    const model = chatModel(cfg, { maxTokens: 4000 });
    if (!model.bindTools)
      throw new AppError(ErrorCodes.INTERNAL, { message: `${cfg.model} can't call tools` });
    return model.bindTools(tools);
  };

  let answer = "";
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      await run.checkStop();
      const reply = await ai.run((cfg) => withTools(cfg).invoke(messages));
      if (round === 0) reading.done();
      messages.push(reply);

      const calls = reply.tool_calls ?? [];
      if (calls.length === 0) {
        answer = textOf(reply.content);
        break;
      }

      for (const call of calls) {
        await run.checkStop();
        messages.push(
          new ToolMessage({
            tool_call_id: call.id ?? "",
            content: await callTool(run, byName, call.name, call.args),
          }),
        );
      }

      if (run.asked) {
        answer = textOf(reply.content);
        break;
      }
      if (round === MAX_ROUNDS - 1) {
        // Out of rounds: ask for a final answer without more tool calls.
        await run.checkStop();
        messages.push(
          new HumanMessage("(System: no more tool calls. Answer now with what you have.)"),
        );
        answer = textOf(
          (await ai.run((cfg) => chatModel(cfg, { maxTokens: 1000 }).invoke(messages))).content,
        );
      }
    }
  } catch (err) {
    if (err instanceof StoppedError) return { stopped: true };
    logger.error(
      `[agent] job=${jobId} failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    reading.done();
    run.step("Something went wrong").fail();
    // Out of free AI uses (and no working key): say so, with where to add a key.
    answer =
      isAppError(err) && err.code === ErrorCodes.AI_LIMIT_REACHED
        ? err.message
        : "Sorry — something went wrong on my side while working on that. Please try again.";
  }

  if (!answer)
    answer = run.asked
      ? ""
      : run.blocks.length || run.actions.length
        ? "Here's what I found."
        : "Done.";
  // Stopped while the last step ran: the portal already saved "Stopped.".
  if (await run.isStopped()) return { stopped: true };
  const messageId = await saveAnswer(run, withoutCardNotes(answer));
  await run.flush();
  return { messageId };
}

/**
 * Runs one tool call with a visible progress step. Errors go back to the model
 * as text it can act on; the person only sees that the step didn't finish.
 */
async function callTool(
  run: Run,
  byName: Map<string, AgentTool>,
  name: string,
  rawArgs: unknown,
): Promise<string> {
  const tool = byName.get(name);
  if (!tool) return JSON.stringify({ error: `No tool named ${name}.` });

  const parsed = tool.schema.safeParse(rawArgs);
  if (!parsed.success) {
    return JSON.stringify({
      error: "Invalid arguments",
      issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    });
  }

  const step = tool.quiet ? null : run.step(tool.label(parsed.data, run));
  try {
    const out = await tool.run(parsed.data, run);
    step?.done(out.detail);
    return JSON.stringify(out.model);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(`[agent] tool ${name} failed: ${message}`);
    step?.fail("Couldn't finish this step");
    return JSON.stringify({ error: message });
  }
}
