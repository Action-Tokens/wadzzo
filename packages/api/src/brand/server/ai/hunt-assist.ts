// ✦ Assist in the hunt's map maker (docs/hunts): a name, a description and one clue per spot,
// written from the spots the brand placed. It only writes text; the spots, their order and
// anything to do with collecting or rewards stay the brand's decision.

import { HumanMessage, SystemMessage } from "@wadzzo/ai";
import { z } from "zod";

import type { Db } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { platformBranding } from "@wadzzo/platform/branding";
import { HUNT_MODE_LABEL, MAX_HUNT_TITLE, type HuntMode } from "@wadzzo/schemas/hunt";

import { chatModel } from "@wadzzo/ai";

import { withAi } from "./run-ai";

const answer = z.object({
  title: z.string().max(80),
  description: z.string().max(600),
  clues: z.array(z.string().max(200)),
});

export type HuntAssist = z.infer<typeof answer>;

export async function assistHunt(
  db: Db,
  userId: string,
  creatorId: string,
  input: { spots: { title: string; lat: number; lng: number }[]; mode: HuntMode; title?: string },
): Promise<HuntAssist> {
  const brand = await db.creator.findUnique({
    where: { id: creatorId },
    select: { name: true, bio: true },
  });
  const spots = input.spots
    .map((s, i) => `${i + 1}. ${s.title} (${s.lat.toFixed(5)}, ${s.lng.toFixed(5)})`)
    .join("\n");
  return withAi({ userId, creatorId }, "text", "hunt.assist", async (ai) => {
    const out = await chatModel(ai)
      .withStructuredOutput(answer, { name: "hunt", strict: true })
      .invoke([
        new SystemMessage(`You write the text for a brand's treasure hunt on ${platformBranding.name}: fans ${HUNT_MODE_LABEL[input.mode].toLowerCase()} from spot to spot with their phone camera and collect a piece of a puzzle at each.
${brand ? `The brand is "${brand.name}"${brand.bio ? ` — ${brand.bio.slice(0, 300)}` : ""}.` : ""}
Return a short inviting hunt name (${MAX_HUNT_TITLE} characters at most, it is written on a map), a two or three sentence description, and exactly one clue per spot in order (what to look for there, under 120 characters).
Rules: write in the language the spot names are in; be specific, no filler, no hashtags or emoji; never invent prices, opening hours, addresses or rewards.`),
        new HumanMessage(
          `${input.title?.trim() ? `Working name: ${input.title.trim()}\n` : ""}Spots in order:\n${spots}`,
        ),
      ]);
    if (!out)
      throw new AppError(ErrorCodes.AI_GENERATION_FAILED, {
        message: "✦ Assist couldn't write this one. Try again.",
      });
    return {
      ...out,
      title: out.title.slice(0, MAX_HUNT_TITLE).trim(),
      clues: out.clues.slice(0, input.spots.length),
    };
  });
}
