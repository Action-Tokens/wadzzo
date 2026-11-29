// src/map-style/run.ts — one "Ask AI" run in the map editor: read the map's saved draft, ask the
// model for edits, keep the ones that pass the style checks, and return them for the person to
// review (nothing is saved here; the editor applies what they keep).

import { randomUUID } from "crypto";
import { ChatOpenAI } from "@langchain/openai";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import type { AgentStep, MapStyleResult, StyleEdit } from "@wadzzo/agent-contract";
import { setJobProgress } from "@wadzzo/jobs";
import {
  checkStyleEdits,
  editLabel,
  styleContextForAi,
  type MapDoc,
  type StyleSpecification,
} from "@wadzzo/map-style";

import { AGENT_MODEL } from "../agent/model";
import { db } from "../lib/db";
import { logger } from "../lib/logger";
import type { Job } from "../types/index";
import { modelAnswer, splitModelEdit, toStyleEdit, type ModelEdit } from "./convert";
import { mapStylePrompt, repairPrompt } from "./prompt";

const payloadSchema = z.object({
  mapId: z.string().min(1),
  theme: z.enum(["light", "dark"]),
  prompt: z.string().trim().min(1).max(2000),
});

/** What an edit changes, to tell whether a second try covered a failed one. */
const targetOf = (e: object) => {
  const x = e as { op?: string; layer?: string | null; name?: string | null; key?: string | null };
  return [x.op, x.layer, x.name ?? x.key].filter(Boolean).join("|");
};

/**
 * One answer's edits against a style: those that pass (and the style with them applied), those
 * left out as the person sees them, and as the model is told about them.
 */
export function checkAnswer(jobId: string, style: StyleSpecification, edits: ModelEdit[]) {
  const skipped: MapStyleResult["skipped"] = [];
  const failed: { target: string; edit: unknown; reason: string }[] = [];
  const proposed: StyleEdit[] = [];
  for (const m of edits.flatMap(splitModelEdit)) {
    const r = toStyleEdit(m);
    if ("edit" in r) proposed.push(r.edit);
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
  const checked = checkStyleEdits(style, proposed);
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
    flush: () => writes,
  };
}

export async function runMapStyleJob(job: Job): Promise<MapStyleResult> {
  const payload = payloadSchema.parse(job.payload);
  const p = progress(job.id);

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
  const context = styleContextForAi(style);
  reading("done", `${context.layers.length} layers`);

  const thinking = p.step("Working out the changes");
  // With no thinking, the model often stops after the first of the many edits a request needs.
  // (The output limit covers the thinking too.)
  const model = new ChatOpenAI({
    model: AGENT_MODEL,
    maxTokens: 32000,
    reasoning: { effort: "medium" },
  }).withStructuredOutput(modelAnswer, { name: "map_edits", strict: true });
  const messages = [
    new SystemMessage(mapStylePrompt(context, payload.theme)),
    new HumanMessage(payload.prompt),
  ];
  const answer = await model.invoke(messages);
  thinking("done", `${answer.edits.length} proposed`);

  const checking = p.step("Checking them against the map");
  const first = checkAnswer(job.id, style, answer.edits);
  let { summary } = answer;
  let { ok, skipped } = first;
  checking(
    "done",
    skipped.length ? `${ok.length} ok, ${skipped.length} to fix` : `${ok.length} ok`,
  );

  // One more try for what failed. If it goes wrong, the person still gets what passed.
  if (first.failed.length) {
    const fixing = p.step("Fixing what didn't fit");
    try {
      const retry = await model.invoke([
        ...messages,
        new AIMessage(JSON.stringify(answer)),
        new HumanMessage(repairPrompt(first.failed.slice(0, 40))),
      ]);
      // Checked on top of what already passed.
      const second = checkAnswer(job.id, first.style, retry.edits);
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
      fixing("done", `${second.ok.length} fixed`);
    } catch (error) {
      logger.warn(`[map-style] ${job.id} couldn't fix the left-out edits: ${String(error)}`);
      fixing("error", "Couldn't fix them");
    }
  }
  // Only edits that change nothing: the summary may claim a change that isn't there.
  if (!ok.length && !skipped.length && first.unchanged.length)
    summary =
      "Nothing on this map would change for that. It may not have the layers it needs (a blank map has no roads, water or labels).";
  await p.flush();

  return {
    summary,
    edits: ok.map((edit) => ({ id: randomUUID().slice(0, 8), label: editLabel(edit), edit })),
    skipped,
  };
}
