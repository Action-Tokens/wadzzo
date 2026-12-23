import type { HuntDraft } from "@wadzzo/agent-contract";
import type { HuntPicture } from "@wadzzo/geo/hunt-paper";
import { MAX_HUNT_TITLE, huntPicture, plainHuntMap } from "@wadzzo/schemas/hunt";

/** What the brand may change on a hunt card in the chat (docs/assistant). */
export type HuntCardDraft = {
  title: string;
  spots: { title: string; clue: string }[];
  coverImage: string | null;
};

export const huntCardStart = (hunt: HuntDraft): HuntCardDraft => ({
  title: hunt.title,
  spots: hunt.spots.map((s) => ({ title: s.title, clue: s.clue })),
  coverImage: null,
});

/** What still stops Create, in plain words; empty when it is ready. */
export function huntCardMissing(d: HuntCardDraft): string[] {
  const missing: string[] = [];
  const title = d.title.trim();
  if (!title) missing.push("Give the hunt a name");
  else if (title.length > MAX_HUNT_TITLE)
    missing.push(`Keep the name to ${MAX_HUNT_TITLE} characters`);
  const noClue = d.spots.flatMap((s, i) => (s.clue.trim() ? [] : [i + 1]));
  if (noClue.length)
    missing.push(`Write a clue for spot${noClue.length > 1 ? "s" : ""} ${noClue.join(", ")}`);
  if (!d.coverImage) missing.push("Add a cover picture");
  return missing;
}

/** The paper map to draw: the same map the server saves (`plainHuntMap`), so its key matches. */
export function huntCardPicture(hunt: HuntDraft, d: HuntCardDraft): HuntPicture {
  return huntPicture({
    title: d.title.trim(),
    spots: hunt.spots,
    map: plainHuntMap(hunt.start, hunt.spots.length),
  })!;
}
