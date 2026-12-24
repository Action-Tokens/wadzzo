// src/agent/tools/engine.ts
//
// The brand's own portal functions (docs/assistant): store items, posts, events, redeems, AI
// credits, layers and more. Offered only when the brand itself is chatting (payload.engine).
// Reads answer straight away; changes become a card the brand confirms.

import type { CardField } from "@wadzzo/agent-contract";
import { z } from "zod";
import { ActError, actClient } from "../act-client";
import { defineTool, plural } from "./define";

const NOT_HERE = "You can't use that here; say which portal page does it.";

/** Refusals the model can't fix become advice; bad input goes back as an error to fix. */
function refused(err: unknown): string | null {
  return err instanceof ActError && [401, 403, 503].includes(err.status) ? NOT_HERE : null;
}

export const engineTools = [
  defineTool({
    name: "find_actions",
    description:
      "Find the brand's own portal functions by plain words: everything the portal's forms do — store items (list, make, change), posts, bounties, membership tiers, page and profile, events and announcements, redeems, QR items, website embeds, reports, AI credits, layers, templates, pin shapes, map designs, pins and hotspots, hunts (send for review, end, copy, delete), home area, wallet balance. " +
      "Returns ids, whether each reads or changes, and the input the top ones take. Use it for anything no other tool does, before saying something can't be done here and before any open_page. Then run_action. Only ever the brand's own things.",
    schema: z.object({ what: z.string().min(1).max(200) }),
    label: (a) => `Looking for how to ${a.what}…`,
    run: async (a, run) => {
      const client = actClient(run);
      try {
        const { actions } = await client.find(a.what);
        const shapes = await Promise.all(
          actions.slice(0, 3).map((x) => client.shape(x.id).then((s) => s.input)),
        );
        return {
          model: {
            actions: actions.map((x, i) => (i < 3 ? { ...x, input: shapes[i] } : x)),
            note: actions.length
              ? "Call run_action with an id. Changes are shown to the person to confirm."
              : "Nothing matched. Try other words, or say which portal page does it.",
          },
          detail: actions.length ? `Found ${plural(actions.length, "way")}` : "Nothing found",
        };
      } catch (err) {
        const advice = refused(err);
        if (advice) return { model: advice, detail: "Not available here" };
        throw err;
      }
    },
  }),

  defineTool({
    name: "run_action",
    description:
      "Run one of the brand's portal functions found with find_actions. A read returns its data. A change is not made: the chat asks the person what's missing, then shows a summary to confirm. " +
      "For a change, call it as soon as you know which change, with only what the person said (never ask_user for its details first). Give `input` as the function's input shape says. " +
      "Leave pictures and media files out (thumbnail, image, cover, media…): the person uploads them on the card. Never make up a web address.",
    schema: z.object({ id: z.string().min(1), input: z.unknown() }),
    label: () => "Checking your brand…",
    run: async (a, run) => {
      try {
        const reply = await actClient(run).run(a.id, a.input);
        if (reply.change) {
          // Cleaned by the brand app: no pictures the model made up.
          const input = "input" in reply ? reply.input : a.input;
          run.propose(
            {
              type: "run_action",
              action: reply.change,
              input,
              ...(reply.fields && { fields: reply.fields }),
            },
            reply.change.title,
          );
          return {
            model: {
              proposed: true,
              summary: reply.change.title,
              note: changeNote(reply.change.wallet === true, leftToAsk(reply.fields, input)),
            },
            detail: "Ready for your review",
          };
        }
        return { model: { data: reply.data ?? null }, detail: "Looked it up" };
      } catch (err) {
        const advice = refused(err);
        if (advice) return { model: advice, detail: "Not available here" };
        throw err;
      }
    },
  }),
];

/** How many of the card's boxes the chat still asks (empty ones). */
function leftToAsk(fields: CardField[] | undefined, input: unknown): number {
  const values =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : { value: input };
  return (fields ?? []).filter((f) => {
    if (f.kind === "summary") return false;
    const v = values[f.key];
    return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
  }).length;
}

/** What the model says with the change (docs/assistant, "Guided questions"). */
function changeNote(wallet: boolean, toAsk: number): string {
  const button = wallet ? "whose button asks their wallet to sign" : "to confirm";
  return toAsk > 0
    ? `The chat now asks the person the remaining questions itself, then shows a summary ${button}. Reply with one short line naming what you took from them (e.g. "Got it: Test cap, $5. A few questions."); don't ask the questions yourself and don't claim it's done.`
    : `Nothing is left to ask: the chat shows a summary ${button}. Reply with one short line (e.g. "Ready: your new bio. Please check it and confirm."); don't claim it's done.`;
}
