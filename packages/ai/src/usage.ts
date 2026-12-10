import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { LLMResult } from "@langchain/core/outputs";

import type { KeySource, Provider } from "./catalog";
import { newId, type SqlDb } from "./db";
import { priceCall, type AiTokens } from "./prices";

/** Who and what a call is for; every model call in it becomes one `AiUsage` row. */
export type UsageScope = {
  /** The person who asked. "anonymous" for public widget visitors. */
  userId: string;
  /** The brand it's billed to; null when an admin acts without one. */
  creatorId: string | null;
  /** Left out: the brand's platform (else "wadzzo"). */
  platformId?: string;
  operation: string;
  jobId?: string | null;
  mapId?: string | null;
};

export type UsageRow = UsageScope & {
  provider: Provider;
  keySource: KeySource;
  model: string;
  tokens: AiTokens;
  durationMs?: number;
  status?: "ok" | "failed";
  error?: string | null;
};

/** Write one row. Never throws: a logging problem must not break the AI call. */
export async function recordAiUsage(db: SqlDb, r: UsageRow): Promise<void> {
  const t = r.tokens;
  try {
    await db.$executeRawUnsafe(
      `INSERT INTO "AiUsage" (
         id, "userId", "creatorId", "platformId", operation, provider, "keySource", model,
         "inputTokens", "cachedInputTokens", "outputTokens", "reasoningTokens", images,
         "costMicroUsd", "durationMs", status, error, "jobId", "mapId"
       ) VALUES (
         $1, $2, $3,
         COALESCE($4, (SELECT "platformId" FROM "Creator" WHERE id = COALESCE($3, $2)), 'wadzzo'),
         $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19
       )`,
      newId(),
      r.userId,
      r.creatorId,
      r.platformId ?? null,
      r.operation,
      r.provider,
      r.keySource,
      r.model,
      Math.round(t.input ?? 0),
      Math.round(t.cachedInput ?? 0),
      Math.round(t.output ?? 0),
      Math.round(t.reasoning ?? 0),
      Math.round(t.images ?? 0),
      priceCall(r.model, t),
      Math.round(r.durationMs ?? 0),
      r.status ?? "ok",
      r.error?.slice(0, 500) ?? null,
      r.jobId ?? null,
      r.mapId ?? null,
    );
  } catch (e) {
    console.error("[ai-usage] could not record", e);
  }
}

/** Writes a call's tokens; given to the code making the call. */
export type UsageLogger = (
  tokens: AiTokens,
  extra?: { durationMs?: number; status?: "ok" | "failed"; error?: string; model?: string },
) => Promise<void>;

type UsageMetadata = {
  input_tokens?: number;
  output_tokens?: number;
  input_token_details?: { cache_read?: number };
  output_token_details?: { reasoning?: number };
};

/** Logs every LangChain chat call it is attached to (OpenAI and Gemini alike). */
export class UsageCallback extends BaseCallbackHandler {
  override name = "ai-usage";
  // Wait for the row, so it exists by the time the request or job reports done.
  override awaitHandlers = true;
  private started = new Map<string, number>();

  constructor(private readonly log: UsageLogger) {
    super();
  }

  override handleLLMStart(_llm: unknown, _prompts: string[], runId: string) {
    this.started.set(runId, Date.now());
  }
  override handleChatModelStart(_llm: unknown, _messages: unknown, runId: string) {
    this.started.set(runId, Date.now());
  }

  override async handleLLMEnd(output: LLMResult, runId: string) {
    const gen = output.generations[0]?.[0] as
      { message?: { usage_metadata?: UsageMetadata } } | undefined;
    const u = gen?.message?.usage_metadata;
    const legacy = output.llmOutput?.tokenUsage as
      { promptTokens?: number; completionTokens?: number } | undefined;
    await this.log(
      {
        input: u?.input_tokens ?? legacy?.promptTokens ?? 0,
        cachedInput: u?.input_token_details?.cache_read ?? 0,
        output: u?.output_tokens ?? legacy?.completionTokens ?? 0,
        reasoning: u?.output_token_details?.reasoning ?? 0,
      },
      { durationMs: this.took(runId) },
    );
  }

  override async handleLLMError(err: unknown, runId: string) {
    await this.log(
      {},
      {
        durationMs: this.took(runId),
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      },
    );
  }

  private took(runId: string) {
    const t = this.started.get(runId);
    this.started.delete(runId);
    return t ? Date.now() - t : 0;
  }
}
