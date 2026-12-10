// src/map-style/run.ts — one "Ask AI" run in the map editor: read the map's saved draft, ask the
// model for edits, keep the ones that pass the style checks, and return them for the person to
// review (nothing is saved here; the editor applies what they keep).
//
// Large requests go in two jobs: a plan (mode "plan": the request split into parts by layer
// group, which the person reviews), then the edits, one model call per part in parallel, each
// seeing only its part's layers in full, merged and checked together at the end.

import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "crypto";
import {
  AIMessage,
  chatModel,
  HumanMessage,
  jobAi,
  SystemMessage,
  type BaseMessage,
  type ChatOptions,
  type JobAi,
  type JobAiRoute,
} from "@wadzzo/ai";
import { z } from "zod";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import type { AgentStep, MapStyleResult, StyleEdit } from "@wadzzo/agent-contract";
import { setJobProgress } from "@wadzzo/jobs";
import {
  checkStyleEdits,
  cleanPlan,
  confineEdit,
  editLabel,
  MAX_PLAN_PARTS,
  MAX_PALETTE,
  outsideScope,
  planContextForAi,
  planGroupNames,
  scopePlan,
  styleContextForAi,
  styleForPart,
  type MapDoc,
  type StyleSpecification,
} from "@wadzzo/map-style";

import { AGENT_MODEL } from "../agent/model";
import { db } from "../lib/db";
import { logger } from "../lib/logger";
import type { Job } from "../types/index";
import {
  bulkFirst,
  mergeParts,
  modelAnswer,
  splitModelEdit,
  targetOf,
  toStyleEdit,
  type ModelEdit,
} from "./convert";
import {
  lookPrompt,
  mapStylePrompt,
  partRequest,
  planPrompt,
  repairPrompt,
  requestText,
} from "./prompt";

const partSchema = z.object({
  id: z.string(),
  title: z.string().max(80),
  instruction: z.string().max(600),
  groups: z.array(z.string()).max(40),
});

/** Longest picture data URL "look" takes (a 1024px JPEG is well under). */
export const MAX_IMAGE_CHARS = 3_000_000;

const payloadSchema = z.object({
  mapId: z.string().min(1),
  theme: z.enum(["light", "dark"]),
  prompt: z.string().trim().min(1).max(2000),
  mode: z.enum(["plan", "edit", "look"]).optional(),
  /** mode "look": a picture of the previewed map (about 1024px across). */
  image: z
    .string()
    .max(MAX_IMAGE_CHARS)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
    .optional(),
  history: z
    .array(z.object({ prompt: z.string().max(600), summary: z.string().max(600) }))
    .max(4)
    .optional(),
  palette: z
    .array(z.string().regex(/^#[0-9a-f]{6}$/i))
    .max(MAX_PALETTE)
    .optional(),
  scope: z.array(z.string().max(120)).max(40).optional(),
  plan: z
    .object({ summary: z.string().max(600), parts: z.array(partSchema).max(MAX_PLAN_PARTS) })
    .optional(),
  /** Which key and model to use (set by the brand app; see @wadzzo/ai routeForJob). */
  ai: z
    .object({
      source: z.enum(["brand", "platform"]),
      provider: z.enum(["openai", "gemini"]),
      model: z.string().min(1).max(120),
      isAdmin: z.boolean(),
      userId: z.string().min(1),
      creatorId: z.string().nullable(),
    })
    .optional(),
});

/**
 * One answer's edits against a style: those that pass (and the style with them applied), those
 * left out as the person sees them, and as the model is told about them.
 */
export function checkAnswer(
  jobId: string,
  style: StyleSpecification,
  edits: ModelEdit[],
  /** The part's layer groups: whole-map edits that name no scope are limited to them. */
  confine: readonly string[] = [],
  /** The groups the person limited the request to: edits outside them are left out. */
  scope: readonly string[] = [],
) {
  const skipped: MapStyleResult["skipped"] = [];
  const failed: { target: string; edit: unknown; reason: string }[] = [];
  const proposed: StyleEdit[] = [];
  for (const m of edits.flatMap(splitModelEdit)) {
    const r = toStyleEdit(m);
    if ("edit" in r && outsideScope(style, r.edit, scope)) {
      const reason = `Outside the part of the map you chose (${scope.join(", ")})`;
      skipped.push({ label: editLabel(r.edit), reason });
      failed.push({ target: targetOf(r.edit), edit: r.edit, reason });
    } else if ("edit" in r) proposed.push(r.edit);
    else {
      skipped.push({
        label: [m.op, m.layer, m.name ?? m.key].filter(Boolean).join(" · "),
        reason: r.reason,
      });
      // Only the fields it used, so the model sees what it sent.
      const sent = Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null));
      failed.push({ target: targetOf(m), edit: sent, reason: r.reason });
    }
  }
  const checked = checkStyleEdits(style, bulkFirst(proposed.map((e) => confineEdit(e, confine))));
  for (const s of checked.skipped) {
    skipped.push({ label: editLabel(s.edit), reason: s.reason });
    failed.push({ target: targetOf(s.edit), edit: s.edit, reason: s.reason });
  }
  for (const f of failed)
    logger.warn(
      `[map-style] ${jobId} left out: ${f.reason} | ${JSON.stringify(f.edit).slice(0, 2000)}`,
    );
  return {
    ok: checked.ok,
    unchanged: checked.unchanged,
    style: checked.style,
    skipped,
    failed,
  };
}

/** Progress steps written to the job, so the editor shows what's happening. */
function progress(jobId: string) {
  const steps: AgentStep[] = [];
  let writes: Promise<unknown> = Promise.resolve();
  const publish = () => {
    const copy = steps.map((s) => ({ ...s }));
    writes = writes
      .then(() => setJobProgress(db, jobId, { steps: copy }))
      .catch((e: unknown) => logger.warn(`[map-style] couldn't save progress: ${String(e)}`));
  };
  return {
    step(label: string) {
      const s: AgentStep = { id: randomUUID().slice(0, 8), label, status: "running" };
      steps.push(s);
      publish();
      return (status: "done" | "error" = "done", detail?: string) => {
        s.status = status;
        if (detail) s.detail = detail;
        publish();
      };
    },
    /** A result so far, for the editor to preview while the rest is made. */
    partial(result: MapStyleResult) {
      writes = writes
        .then(() => setJobProgress(db, jobId, { partial: result }))
        .catch((e: unknown) =>
          logger.warn(`[map-style] couldn't save a partial result: ${String(e)}`),
        );
    },
    flush: () => writes,
  };
}

/**
 * The running job's AI: the key and model the brand app routed it to (the brand's own key, else
 * the platform's), with usage logged per call. Set once per job in runMapStyleJob.
 */
const jobAiStore = new AsyncLocalStorage<JobAi>();

/** One structured answer from the job's model; moves to the free allowance if the brand's key fails. */
function ask<S extends z.ZodType<Record<string, unknown>>>(
  schema: S,
  name: string,
  opts: ChatOptions,
  messages: BaseMessage[],
): Promise<z.infer<S>> {
  const ai = jobAiStore.getStore();
  if (!ai) throw new AppError(ErrorCodes.INTERNAL, { message: "map_style: no AI for this job" });
  return ai.run(
    (cfg) =>
      chatModel(cfg, opts)
        .withStructuredOutput(schema, { name, strict: true })
        .invoke(messages) as Promise<z.infer<S>>,
  );
}

/** The edit model thinks first (without it, it often stops after the first of many edits). */
const EDIT_OPTS: ChatOptions = { maxTokens: 32000, reasoning: "medium" };

const planAnswer = z.object({
  summary: z.string().describe("One sentence on the overall result, for the person"),
  parts: z
    .array(
      z.object({
        title: z.string().describe("1–3 words, e.g. Water & land"),
        instruction: z.string().describe("The complete task for this part"),
        groups: z.array(z.string()).describe("Group names this part edits, exactly as listed"),
      }),
    )
    .max(MAX_PLAN_PARTS),
  question: z
    .object({
      text: z.string().describe("One short question"),
      options: z.array(z.string()).max(4).describe("2–4 short answers"),
    })
    .nullable()
    .describe("Only for a request too vague to act on; null otherwise"),
});

const lookAnswer = z.object({
  good: z.boolean().describe("True when nothing needs fixing"),
  notes: z
    .array(
      z.object({
        text: z.string().describe("The problem, one short sentence"),
        ask: z.string().describe("A follow-up request that fixes it"),
      }),
    )
    .max(4),
});

/** The snapshot check: what the model sees in a picture of the previewed map. */
async function lookAt(
  payload: z.infer<typeof payloadSchema>,
  image: string,
): Promise<MapStyleResult> {
  const answer = await ask(lookAnswer, "map_look", { maxTokens: 6000, reasoning: "medium" }, [
    new SystemMessage(lookPrompt(payload.theme)),
    new HumanMessage({
      content: [
        { type: "text", text: `They asked for: ${JSON.stringify(payload.prompt)}` },
        { type: "image_url", image_url: { url: image, detail: "high" } },
      ],
    }),
  ]);
  const notes = answer.notes
    .map((n) => ({ text: n.text.trim().slice(0, 300), ask: n.ask.trim().slice(0, 300) }))
    .filter((n) => n.text && n.ask)
    .slice(0, 4);
  const good = answer.good || !notes.length;
  return {
    summary: good
      ? "It looks right: readable labels, and the parts sit well together."
      : `${notes.length} thing${notes.length === 1 ? "" : "s"} to look at.`,
    edits: [],
    skipped: [],
    look: { good, notes: good ? [] : notes },
  };
}

type Outcome = {
  summary: string;
  ok: StyleEdit[];
  skipped: MapStyleResult["skipped"];
  unchanged: number;
};

/**
 * One model call for edits (plus one retry for what fails the checks). `seen` is the style the
 * model is shown (the whole map, or one part's layers); edits are always checked on `style`.
 */
async function editOnce(
  jobId: string,
  style: StyleSpecification,
  seen: StyleSpecification,
  theme: string,
  request: string,
  report: (stage: "proposed" | "fixing", n: number) => void,
  confine: readonly string[] = [],
  scope: readonly string[] = [],
): Promise<Outcome> {
  const messages: BaseMessage[] = [
    new SystemMessage(mapStylePrompt(styleContextForAi(seen), theme)),
    new HumanMessage(request),
  ];
  const answer = await ask(modelAnswer, "map_edits", EDIT_OPTS, messages);
  report("proposed", answer.edits.length);
  const first = checkAnswer(jobId, style, answer.edits, confine, scope);
  let { summary } = answer;
  let { ok, skipped } = first;

  // One more try for what failed. If it goes wrong, the person still gets what passed.
  if (first.failed.length) {
    report("fixing", first.failed.length);
    try {
      const retry = await ask(modelAnswer, "map_edits", EDIT_OPTS, [
        ...messages,
        new AIMessage(JSON.stringify(answer)),
        new HumanMessage(repairPrompt(first.failed.slice(0, 40))),
      ]);
      // Checked on top of what already passed.
      const second = checkAnswer(jobId, first.style, retry.edits, confine, scope);
      ok = [...first.ok, ...second.ok];
      // Whatever the retry didn't put right stays listed. (first.skipped and first.failed
      // are in the same order.)
      const covered = new Set([...second.ok.map(targetOf), ...second.failed.map((f) => f.target)]);
      skipped = [
        ...second.skipped,
        ...first.skipped.filter((_, i) => !covered.has(first.failed[i]!.target)),
      ];
      // The first summary describes the whole request; the retry's is only about the repair,
      // so it's used when there was nothing else (it then says why it couldn't be done).
      if (!first.ok.length) summary = retry.summary;
    } catch (error) {
      logger.warn(`[map-style] ${jobId} couldn't fix the left-out edits: ${String(error)}`);
    }
  }
  return { summary, ok, skipped, unchanged: first.unchanged.length };
}

const NOTHING_CHANGES =
  "Nothing on this map would change for that. It may not have the layers it needs (a blank map has no roads, water or labels).";

export async function runMapStyleJob(job: Job): Promise<MapStyleResult> {
  const payload = payloadSchema.parse(job.payload);
  const mode = payload.mode ?? "edit";
  // Jobs queued before AI routes existed run on the platform's default, as they did then.
  const route: JobAiRoute = payload.ai ?? {
    source: "platform",
    provider: "openai",
    model: AGENT_MODEL,
    isAdmin: true,
    userId: job.creatorId,
    creatorId: job.creatorId,
  };
  const ai = jobAi(
    db,
    { slot: "map", operation: `map.${mode}`, jobId: job.id, mapId: payload.mapId },
    route,
  );
  return jobAiStore.run(ai, () => runMapStyle(job, payload));
}

async function runMapStyle(
  job: Job,
  payload: z.infer<typeof payloadSchema>,
): Promise<MapStyleResult> {
  const p = progress(job.id);

  /* ---- The snapshot check: no map reading, just the picture. ---- */
  if (payload.mode === "look") {
    if (!payload.image)
      throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "map_style look: no picture" });
    const looking = p.step("Looking at the map");
    const out = await lookAt(payload, payload.image);
    looking("done", out.look?.good ? "looks right" : `${out.look?.notes.length ?? 0} notes`);
    await p.flush();
    // The picture has done its job: don't keep a copy of it in the jobs table.
    const { image: _image, ...rest } = payload;
    await db.job
      .update({ where: { id: job.id }, data: { payload: rest } })
      .catch((e: unknown) => logger.warn(`[map-style] couldn't drop the picture: ${String(e)}`));
    return out;
  }

  const reading = p.step("Reading your map");
  const map = await db.customMap.findUnique({
    where: { id: payload.mapId },
    select: { draft: true },
  });
  const style = (map?.draft as MapDoc | undefined)?.styles?.[payload.theme];
  if (!style) {
    reading("error", "Map not found");
    await p.flush();
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
      message: `map_style: map ${payload.mapId} not found`,
    });
  }
  reading("done", `${style.layers.length} layers`);
  // The groups the person limited the request to (names this map really has).
  const known = new Set(planGroupNames(style));
  const scope = [...new Set(payload.scope ?? [])].filter((g) => known.has(g));

  /* ---- Planning: what the parts are (the person reviews them before edits are made). ---- */
  if (payload.mode === "plan") {
    const planning = p.step("Planning the changes");
    const answer = await ask(planAnswer, "map_plan", { maxTokens: 8000, reasoning: "low" }, [
      new SystemMessage(
        planPrompt(
          planContextForAi(scope.length ? styleForPart(style, scope) : style),
          payload.theme,
          scope.length ? scope : planGroupNames(style),
        ),
      ),
      new HumanMessage(requestText({ ...payload, scope })),
    ]);
    const options = (answer.question?.options ?? [])
      .map((o) => o.trim().slice(0, 80))
      .filter(Boolean);
    if (answer.question?.text.trim() && options.length >= 2) {
      const text = answer.question.text.trim().slice(0, 200);
      planning("done", "needs one answer");
      await p.flush();
      return {
        summary: text,
        edits: [],
        skipped: [],
        question: { text, options: options.slice(0, 4) },
      };
    }
    const plan = scopePlan(cleanPlan(answer, style, payload.prompt), scope);
    planning("done", `${plan.parts.length} part${plan.parts.length === 1 ? "" : "s"}`);
    await p.flush();
    return { summary: plan.summary, edits: [], skipped: [], plan };
  }

  /* ---- One call for the whole request (small requests, or no plan). ---- */
  // The person may have edited the plan: cleaned again (known groups only, sizes capped).
  const request = requestText({ ...payload, scope });
  const parts = payload.plan
    ? scopePlan(cleanPlan(payload.plan, style, payload.prompt), scope).parts
    : [];
  if (parts.length <= 1) {
    const part = parts[0];
    const thinking = p.step("Working out the changes");
    let checking: ReturnType<typeof p.step> | null = null;
    const out = await editOnce(
      job.id,
      style,
      part ? styleForPart(style, part.groups) : scope.length ? styleForPart(style, scope) : style,
      payload.theme,
      part ? partRequest(request, part, []) : request,
      (stage, n) => {
        if (stage === "proposed") {
          thinking("done", `${n} proposed`);
          checking = p.step("Checking them against the map");
        } else {
          checking?.("done", `${n} to fix`);
          checking = p.step("Fixing what didn't fit");
        }
      },
      part?.groups ?? scope,
      scope,
    );
    (checking as ReturnType<typeof p.step> | null)?.("done", `${out.ok.length} ok`);
    await p.flush();
    return {
      summary:
        !out.ok.length && !out.skipped.length && out.unchanged ? NOTHING_CHANGES : out.summary,
      edits: out.ok.map((edit) => ({ id: randomUUID().slice(0, 8), label: editLabel(edit), edit })),
      skipped: out.skipped,
    };
  }

  /* ---- Part by part, in parallel: each sees only its own layers, in full. ---- */
  // As each part finishes, the parts done so far go to the editor to preview (checked together).
  const finished: (Outcome | null | undefined)[] = parts.map(() => undefined);
  const shareSoFar = () => {
    const done = finished.filter((o) => o !== undefined).length;
    if (done === parts.length) return;
    const soFar = checkStyleEdits(style, mergeParts(finished.map((o) => o?.ok ?? [])));
    p.partial({
      summary: payload.plan?.summary ?? "",
      edits: soFar.ok.map((edit) => ({
        id: randomUUID().slice(0, 8),
        label: editLabel(edit),
        edit,
      })),
      skipped: [],
      soFar: { done, total: parts.length },
    });
  };
  const outcomes = await Promise.all(
    parts.map(async (part, i) => {
      const done = p.step(part.title);
      try {
        const out = await editOnce(
          job.id,
          style,
          styleForPart(style, part.groups),
          payload.theme,
          partRequest(
            request,
            part,
            parts.filter((o) => o !== part),
          ),
          () => undefined,
          part.groups,
          scope,
        );
        done(
          "done",
          out.ok.length
            ? `${out.ok.length} change${out.ok.length === 1 ? "" : "s"}`
            : "Nothing to change",
        );
        finished[i] = out;
        shareSoFar();
        return { part, out };
      } catch (error) {
        logger.warn(`[map-style] ${job.id} part "${part.title}" failed: ${String(error)}`);
        done("error", "Couldn't do this part");
        finished[i] = null;
        shareSoFar();
        return { part, out: null };
      }
    }),
  );

  // Together: later parts win on the same thing, and the whole set must still pass.
  const together = p.step("Checking it all together");
  const merged = checkStyleEdits(style, mergeParts(outcomes.map((o) => o.out?.ok ?? [])));
  const skipped = [
    ...outcomes.flatMap((o) => o.out?.skipped ?? []),
    ...merged.skipped.map((s) => ({ label: editLabel(s.edit), reason: s.reason })),
  ];
  together("done", `${merged.ok.length} changes`);
  await p.flush();

  // The plan's summary covers the whole look; when a part did nothing, its own words say why.
  const missed = outcomes.filter((o) => !o.out?.ok.length);
  const summary = missed.length
    ? [
        payload.plan?.summary,
        ...missed.map((o) =>
          o.out
            ? `${o.part.title}: ${o.out.summary}`
            : `${o.part.title}: couldn't be done this time.`,
        ),
      ]
        .filter(Boolean)
        .join(" ")
    : (payload.plan?.summary ?? outcomes.map((o) => o.out?.summary).join(" "));

  return {
    summary: merged.ok.length || skipped.length ? summary : NOTHING_CHANGES,
    edits: merged.ok.map((edit) => ({
      id: randomUUID().slice(0, 8),
      label: editLabel(edit),
      edit,
    })),
    skipped,
  };
}
