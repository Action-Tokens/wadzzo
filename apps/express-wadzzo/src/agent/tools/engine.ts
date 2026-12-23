// src/agent/tools/engine.ts
//
// The brand's own portal functions (docs/assistant): store items, posts, events, redeems, AI
// credits, layers and more. Offered only when the brand itself is chatting (payload.engine).
// Reads answer straight away; changes become a card the brand confirms.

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
      "Find the brand's own portal functions by plain words (e.g. 'store items', 'ai credits', 'redeemed pins', 'rename layer'). Returns ids, whether each reads or changes, and the input the top ones take. Use before run_action. Only ever the brand's own things.",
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
      "Run one of the brand's portal functions found with find_actions. A read returns its data. A change is not made: the person gets a card to confirm it. Give `input` exactly as the function's input shape says.",
    schema: z.object({ id: z.string().min(1), input: z.unknown() }),
    label: () => "Checking your brand…",
    run: async (a, run) => {
      try {
        const reply = await actClient(run).run(a.id, a.input);
        if (reply.change) {
          run.propose(
            { type: "run_action", action: reply.change, input: a.input },
            reply.change.title,
          );
          return {
            model: {
              proposed: true,
              summary: reply.change.title,
              note: "The person sees a confirmation card and decides. Tell them briefly what you prepared; don't claim it's done.",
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
