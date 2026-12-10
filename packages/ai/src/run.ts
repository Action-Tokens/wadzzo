import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";

import { AppError, ErrorCodes, isAppError } from "@wadzzo/errors";

import {
  CURATED,
  PROVIDER_INFO,
  PROVIDERS,
  providerServes,
  type KeySource,
  type Provider,
  type Slot,
} from "./catalog";
import type { SqlDb } from "./db";
import {
  classifyKeyError,
  keyUsable,
  keyWorked,
  listChoices,
  listKeys,
  markKey,
  readKey,
  type ModelChoice,
} from "./keys";
import { freeDailyLimit, quotaKindOf, refundFreeUse, reserveFreeUse } from "./quota";
import { recordAiUsage, UsageCallback, type UsageLogger, type UsageScope } from "./usage";

/* ── The platform's own keys and default models ────────────────────────────── */

export const platformKey = (p: Provider): string | undefined => {
  const v = (p === "openai" ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY)?.trim();
  return v ? v : undefined;
};

/** Providers the platform has a key for. */
export const platformProviders = (): Provider[] => PROVIDERS.filter((p) => platformKey(p));

/** The platform's default model for a slot on a provider (overridable per environment). */
export function defaultModel(provider: Provider, slot: Slot): string {
  const env = process.env;
  if (provider === "openai") {
    const text = env.OPENAI_TEXT_MODEL ?? "gpt-5.4-mini";
    if (slot === "image") return env.OPENAI_IMAGE_MODEL ?? "gpt-image-2";
    if (slot === "map") return env.AGENT_MODEL ?? text;
    return text;
  }
  if (slot === "image") return env.GEMINI_IMAGE_MODEL ?? CURATED.gemini.image[0]!;
  return env.GEMINI_TEXT_MODEL ?? CURATED.gemini.text[0]!;
}

/** Which platform provider the free allowance uses (AI_FREE_PROVIDER, else OpenAI). */
function freeProvider(slot: Slot): Provider | undefined {
  const wanted = process.env.AI_FREE_PROVIDER === "gemini" ? "gemini" : "openai";
  const usable = platformProviders().filter((p) => providerServes(p, slot));
  return usable.includes(wanted) ? wanted : usable[0];
}

export type AiConfig = { provider: Provider; model: string; apiKey: string; source: KeySource };

/** Admins: their own choice among the platform's providers, else the free-allowance default. */
function platformConfig(slot: Slot, choice?: ModelChoice): AiConfig {
  const chosen =
    choice && platformKey(choice.provider) && providerServes(choice.provider, slot)
      ? choice
      : undefined;
  const provider = chosen?.provider ?? freeProvider(slot);
  const apiKey = provider && platformKey(provider);
  if (!provider || !apiKey)
    throw new AppError(ErrorCodes.CONFIG_MISSING, {
      message: "AI isn't set up on this server (no platform OpenAI or Gemini key).",
    });
  const model =
    chosen && (slot !== "map" || CURATED[provider].map.includes(chosen.model))
      ? chosen.model
      : defaultModel(provider, slot);
  return { provider, model, apiKey, source: "platform" };
}

/* ── Who is asking, and what for ───────────────────────────────────────────── */

export type AiRequest = {
  /** The signed-in person. For a brand, their user id is the brand's id. */
  userId: string;
  /** Admins use the platform's keys and aren't limited. */
  isAdmin: boolean;
  slot: Slot;
  operation: string;
  /** The brand to bill when an admin acts for one (brands are billed to themselves). */
  creatorId?: string | null;
  platformId?: string;
  mapId?: string | null;
  jobId?: string | null;
};

const scopeOf = (r: AiRequest): UsageScope => ({
  userId: r.userId,
  creatorId: r.isAdmin ? (r.creatorId ?? null) : r.userId,
  platformId: r.platformId,
  operation: r.operation,
  jobId: r.jobId,
  mapId: r.mapId,
});

/** A resolved config plus what the call code needs to log its usage. */
export type AiCall = AiConfig & {
  /** For native calls (images, web search): write one usage row. */
  log: UsageLogger;
  /** For LangChain models: logs every chat call (see chatModel). */
  callbacks: BaseCallbackHandler[];
};

function callFor(db: SqlDb, req: AiRequest, cfg: AiConfig): AiCall {
  const scope = scopeOf(req);
  const log: UsageLogger = (tokens, extra) =>
    recordAiUsage(db, {
      ...scope,
      provider: cfg.provider,
      keySource: cfg.source,
      model: extra?.model ?? cfg.model,
      tokens,
      durationMs: extra?.durationMs,
      status: extra?.status,
      error: extra?.error,
    });
  return { ...cfg, log, callbacks: [new UsageCallback(log)] };
}

/**
 * The brand's own key for this slot, if it has a usable one: the provider it chose for the slot,
 * else the first provider it has a key for that can do the slot.
 */
async function brandConfig(db: SqlDb, userId: string, slot: Slot): Promise<AiConfig | null> {
  const [keys, choices] = await Promise.all([listKeys(db, userId), listChoices(db, userId)]);
  const choice = choices.find((c) => c.slot === slot);
  const candidates = keys.filter((k) => providerServes(k.provider, slot) && keyUsable(k));
  const key =
    candidates.find((k) => k.provider === choice?.provider) ??
    candidates.sort((a, b) => PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider))[0];
  if (!key) return null;
  const apiKey = await readKey(db, userId, key.provider);
  if (!apiKey) return null;
  const model =
    choice?.provider === key.provider &&
    (slot !== "map" || CURATED[key.provider].map.includes(choice.model))
      ? choice.model
      : CURATED[key.provider][slot][0]!;
  return { provider: key.provider, model, apiKey, source: "brand" };
}

/* ── Errors people see ─────────────────────────────────────────────────────── */

type KeyFailure = { provider: Provider; status: "invalid" | "no_credits" | "error" };

function limitError(slot: Slot, failed?: KeyFailure) {
  const n = freeDailyLimit()[quotaKindOf(slot)];
  const what = slot === "image" ? "AI images" : "AI uses";
  const message = failed
    ? `Your ${PROVIDER_INFO[failed.provider].label} key ${failed.status === "no_credits" ? "is out of credits" : "was rejected"}, and today's ${n} free ${what} are used up. Top up your ${PROVIDER_INFO[failed.provider].label} account or add another key on the AI & credits page.`
    : `You've used today's ${n} free ${what}. Add your own OpenAI or Gemini key on the AI & credits page to keep going.`;
  return new AppError(ErrorCodes.AI_LIMIT_REACHED, { message, details: { slot } });
}

/** A provider error, worded for people. App errors pass through unchanged. */
export function friendlyAiError(e: unknown): AppError {
  if (isAppError(e)) return e;
  const err = e as { status?: number; message?: string } | null;
  const text = err?.message ?? String(e);
  console.error("[ai]", e);
  let message = "The AI couldn't finish that. Try again.";
  if (/safety|moderation|policy|blocked/i.test(text))
    message = "That was blocked by the AI's safety filter. Try wording it differently.";
  else if (err?.status === 429 || /rate limit|429/i.test(text))
    message = "The AI is busy right now. Try again in a moment.";
  return new AppError(ErrorCodes.AI_GENERATION_FAILED, { message, cause: e });
}

/* ── Running a call ────────────────────────────────────────────────────────── */

/**
 * Run `work` with the right key and model, in this order:
 * 1. the brand's own key for the slot, while it works;
 * 2. if there is none, or the provider rejects it (invalid, out of credits), one of the brand's
 *    free daily uses on the platform's keys (the key is marked as failing so it isn't retried on
 *    every click);
 * 3. with no free uses left, AI_LIMIT_REACHED, which tells the person to add a key.
 * Admins always use the platform's keys, unlimited. Every model call is logged.
 */
export async function runAi<T>(
  db: SqlDb,
  req: AiRequest,
  work: (ai: AiCall) => Promise<T>,
): Promise<T> {
  let failed: KeyFailure | undefined;
  if (!req.isAdmin) {
    const own = await brandConfig(db, req.userId, req.slot);
    if (own) {
      try {
        const out = await work(callFor(db, req, own));
        await keyWorked(db, req.userId, own.provider);
        return out;
      } catch (e) {
        const why = classifyKeyError(e);
        if (!why) throw friendlyAiError(e);
        await markKey(db, req.userId, own.provider, why.status, why.message);
        failed = {
          provider: own.provider,
          status: why.status === "no_credits" ? "no_credits" : "invalid",
        };
      }
    }
  }
  return onPlatform(db, req, work, failed);
}

async function onPlatform<T>(
  db: SqlDb,
  req: AiRequest,
  work: (ai: AiCall) => Promise<T>,
  failed?: KeyFailure,
): Promise<T> {
  const choices = req.isAdmin ? await listChoices(db, req.userId) : [];
  const cfg = platformConfig(
    req.slot,
    choices.find((c) => c.slot === req.slot),
  );
  const kind = quotaKindOf(req.slot);
  const counted = !req.isAdmin;
  if (counted && !(await reserveFreeUse(db, req.userId, kind))) throw limitError(req.slot, failed);
  try {
    return await work(callFor(db, req, cfg));
  } catch (e) {
    if (counted) await refundFreeUse(db, req.userId, kind);
    throw friendlyAiError(e);
  }
}

/* ── Jobs (the worker makes the calls) ─────────────────────────────────────── */

/** What a job's payload carries about its AI: no secrets, the worker reads keys itself. */
export type JobAiRoute = {
  source: KeySource;
  provider: Provider;
  model: string;
  isAdmin: boolean;
  /** The person who asked. */
  userId: string;
  /** The brand billed (null for an admin without one). */
  creatorId: string | null;
};

/**
 * Decide a job's key before it's queued: the brand's own key if it has a usable one, else one
 * free use is taken now (as the old daily limit did), else AI_LIMIT_REACHED.
 */
export async function routeForJob(
  db: SqlDb,
  req: AiRequest,
  /** `free`: don't take a free use (e.g. running a plan the person already paid one for). */
  opts: { free?: boolean } = {},
): Promise<JobAiRoute> {
  const creatorId = scopeOf(req).creatorId;
  if (!req.isAdmin) {
    const own = await brandConfig(db, req.userId, req.slot);
    if (own)
      return {
        source: "brand",
        provider: own.provider,
        model: own.model,
        isAdmin: false,
        userId: req.userId,
        creatorId,
      };
  }
  const choices = req.isAdmin ? await listChoices(db, req.userId) : [];
  const cfg = platformConfig(
    req.slot,
    choices.find((c) => c.slot === req.slot),
  );
  if (!req.isAdmin && !opts.free && !(await reserveFreeUse(db, req.userId, quotaKindOf(req.slot))))
    throw limitError(req.slot);
  return {
    source: "platform",
    provider: cfg.provider,
    model: cfg.model,
    isAdmin: req.isAdmin,
    userId: req.userId,
    creatorId,
  };
}

/** Give back the free use a job took, when it couldn't be queued. */
export async function refundJobRoute(
  db: SqlDb,
  userId: string,
  slot: Slot,
  route: JobAiRoute,
  opts: { free?: boolean } = {},
) {
  if (route.source === "platform" && !route.isAdmin && !opts.free)
    await refundFreeUse(db, userId, quotaKindOf(slot));
}

/**
 * In the worker: run a job's model calls on the key it was routed to. If the brand's key is
 * rejected partway, the rest of the job moves to one free use on the platform's keys (taken
 * once per job), or fails with AI_LIMIT_REACHED when none are left.
 */
export function jobAi(db: SqlDb, job: Omit<AiRequest, "userId" | "isAdmin">, route: JobAiRoute) {
  const req: AiRequest = {
    ...job,
    userId: route.userId,
    isAdmin: route.isAdmin,
    creatorId: route.creatorId,
  };
  const r = req;
  let current: Promise<AiConfig> = (async () => {
    if (route.source === "platform") {
      const key = platformKey(route.provider);
      if (key)
        return {
          provider: route.provider,
          model: route.model,
          apiKey: key,
          source: "platform" as const,
        };
      return platformConfig(req.slot);
    }
    const apiKey = await readKey(db, req.userId, route.provider);
    if (apiKey)
      return { provider: route.provider, model: route.model, apiKey, source: "brand" as const };
    return moveToPlatform();
  })();
  let moved: Promise<AiConfig> | null = null;

  function moveToPlatform(failed?: KeyFailure): Promise<AiConfig> {
    moved ??= (async () => {
      if (!r.isAdmin && !(await reserveFreeUse(db, req.userId, quotaKindOf(req.slot))))
        throw limitError(req.slot, failed);
      return platformConfig(req.slot);
    })();
    return moved;
  }

  return {
    /** The config calls currently use (the first call waits for it). */
    config: () => current,
    async run<T>(work: (ai: AiCall) => Promise<T>): Promise<T> {
      const cfg = await current;
      try {
        const out = await work(callFor(db, r, cfg));
        if (cfg.source === "brand") await keyWorked(db, req.userId, cfg.provider);
        return out;
      } catch (e) {
        const why = cfg.source === "brand" ? classifyKeyError(e) : null;
        if (!why) throw e;
        await markKey(db, req.userId, cfg.provider, why.status, why.message);
        current = moveToPlatform({
          provider: cfg.provider,
          status: why.status === "no_credits" ? "no_credits" : "invalid",
        });
        return work(callFor(db, r, await current));
      }
    },
  };
}
export type JobAi = ReturnType<typeof jobAi>;
