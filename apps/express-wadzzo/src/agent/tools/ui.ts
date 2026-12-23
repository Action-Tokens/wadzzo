// src/agent/tools/ui.ts — cards the person sees: results, questions, map taps and page links.

import { isInternalHref } from "@wadzzo/agent-contract";
import { z } from "zod";
import { defineTool } from "./define";

export const uiTools = [
  defineTool({
    name: "show_results",
    description:
      "Show a result set (any ref from a search/find/report tool) to the person as a card; places, pins, hotspots and events also appear on the map. " +
      "Optionally only some items (their keys/ids). Always show results you talk about — don't list them in your reply.",
    schema: z.object({
      ref: z.string(),
      title: z.string().max(80).optional().describe("Card title, e.g. 'Parks in Clinton County'"),
      only: z
        .array(z.string())
        .max(200)
        .optional()
        .describe("Keys (places) or ids (pins, hotspots, events) to show; omit for all"),
    }),
    quiet: true,
    label: () => "",
    run: async (a, run) => {
      const block = run.show(a.ref, a.title, a.only);
      const count = "items" in block ? block.items.length : 0;
      return { model: { shown: true, card: block.kind, items: count } };
    },
  }),

  defineTool({
    name: "ask_user",
    description:
      "Ask the person ONE question with tappable options when you genuinely need their choice to continue (which area, which pins, " +
      "what kind of places, which settings). Ends your turn: their answer comes back as their next message. Prefer 2–6 short options. " +
      "Don't ask what you can find out with a tool, and don't ask for confirmation of changes — propose them instead.",
    schema: z.object({
      question: z.string().max(200),
      options: z
        .array(z.object({ label: z.string().max(60), description: z.string().max(140).optional() }))
        .min(2)
        .max(8),
      multiple: z.boolean().default(false).describe("Let them pick several"),
      allowOther: z.boolean().default(true).describe("Also let them type their own answer"),
    }),
    quiet: true,
    label: () => "",
    run: async (a, run) => {
      run.ask({
        kind: "choices",
        id: `ask_${run.blocks.length + 1}_${Date.now().toString(36)}`,
        question: a.question,
        options: a.options.map((o, i) => ({
          id: `o${i + 1}`,
          label: o.label,
          description: o.description,
        })),
        multiple: a.multiple,
        allowOther: a.allowOther,
      });
      return {
        model: {
          asked: true,
          note: "Stop here. Write one short sentence, if anything; the card carries the question.",
        },
      };
    },
  }),

  defineTool({
    name: "ask_map_tap",
    description:
      "Ask the person to tap places on their map (e.g. where a pin, a hotspot's centre or a hunt's spots go). Ends your turn: " +
      "the points they tapped come back as their next message. `max` = how many taps you need (1–25).",
    schema: z.object({
      question: z
        .string()
        .max(200)
        .describe("Plain and short, e.g. 'Tap where the hotspot's middle is'"),
      max: z
        .number()
        .int()
        .default(1)
        .transform((n) => Math.min(25, Math.max(1, n))),
      trail: z
        .boolean()
        .optional()
        .describe("True for a hunt's start and spots: the taps are joined in order on the map"),
    }),
    quiet: true,
    label: () => "",
    run: async (a, run) => {
      run.ask({
        kind: "pick_on_map",
        id: `tap_${run.blocks.length + 1}_${Date.now().toString(36)}`,
        question: a.question,
        max: a.max,
        ...(a.trail && { trail: true }),
      });
      return {
        model: {
          asked: true,
          note: "Stop here. Write one short sentence, if anything; the card carries the question.",
        },
      };
    },
  }),

  defineTool({
    name: "open_page",
    description:
      "Give the person a button to a portal page (a path like /stores or /pins?hunt=new), for things done there: " +
      "anything that needs their wallet, or that you can't do in chat.",
    schema: z.object({
      label: z.string().max(60).describe("The button, e.g. 'Open the store'"),
      href: z.string().max(300),
      note: z.string().max(200).optional().describe("One line on what to do there"),
    }),
    quiet: true,
    label: () => "",
    run: async (a, run) => {
      if (!isInternalHref(a.href))
        throw new Error("Only portal pages (a path like /stores) can be opened.");
      if (run.asked)
        throw new Error("Wait for the answer to your question first; offer the page after it.");
      run.blocks.push({
        kind: "open_page",
        id: `page_${run.blocks.length + 1}_${Date.now().toString(36)}`,
        label: a.label,
        href: a.href,
        ...(a.note ? { note: a.note } : {}),
      });
      return { model: { shown: true, note: "The person sees a button to that page." } };
    },
  }),
];
