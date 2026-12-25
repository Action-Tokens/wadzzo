import type { HuntDraft } from "@wadzzo/agent-contract";

import type { AgentMarker } from "../agent-map";
import type { HuntPicture } from "@wadzzo/geo/hunt-paper";
import { MAX_HUNT_TITLE, huntPicture, plainHuntMap, type HuntMap } from "@wadzzo/schemas/hunt";

/** What the brand may change on a hunt card in the chat (docs/assistant). */
export type HuntCardDraft = {
  title: string;
  spots: { title: string; clue: string }[];
  coverImage: string | null;
  /** What fans win for finishing: none, or a store item (`assetId` null until one is picked). */
  reward: { assetId: number | null; limit: number } | null;
  /** How many fans can play; null = no limit. */
  maxPlayers: number | null;
};

export const huntCardStart = (hunt: HuntDraft): HuntCardDraft => ({
  title: hunt.title,
  spots: hunt.spots.map((s) => ({ title: s.title, clue: s.clue })),
  coverImage: null,
  reward: null,
  maxPlayers: null,
});

/** What still stops Create, in plain words; empty when it is ready. */
export function huntCardMissing(d: HuntCardDraft): string[] {
  const missing: string[] = [];
  const title = d.title.trim();
  if (!title) missing.push("Give the hunt a title");
  else if (title.length > MAX_HUNT_TITLE)
    missing.push(`Keep the title to ${MAX_HUNT_TITLE} characters`);
  const noClue = d.spots.flatMap((s, i) => (s.clue.trim() ? [] : [i + 1]));
  if (noClue.length)
    missing.push(`Write a clue for spot${noClue.length > 1 ? "s" : ""} ${noClue.join(", ")}`);
  if (!d.coverImage) missing.push("Add a cover picture");
  if (d.reward && d.reward.assetId == null) missing.push("Pick the reward item");
  return missing;
}

/**
 * Where fans begin: spot 1. No extra start point (an older AI worker still sends its own start
 * a little before spot 1; it isn't used). The server saves the same (`agent/actions.ts`).
 */
export const huntCardBegin = (hunt: Pick<HuntDraft, "spots">) => {
  const first = hunt.spots[0]!;
  return { lat: first.lat, lng: first.lng };
};

/** The paper map to draw: the same map the server saves (`plainHuntMap`), so its key matches. */
export function huntCardPicture(hunt: HuntDraft, d: HuntCardDraft): HuntPicture {
  return huntPicture({
    title: d.title.trim(),
    spots: hunt.spots,
    map: plainHuntMap(huntCardBegin(hunt), hunt.spots.length),
  })!;
}

/**
 * A saved hunt's paper map drawn again with a new name (a hunt renamed from the chat): its own
 * lines and drawings, so the key matches what the server checks. Null when it has no map yet.
 */
export function renamedHuntPicture(
  h: { spots: { lat: number; lng: number }[]; map: HuntMap | null },
  title: string,
): HuntPicture | null {
  return huntPicture({ title: title.trim(), spots: h.spots, map: h.map });
}

/** A date-time as the day it is here ("2027-02-01"), for a date box; "" when there's none. */
export function localDay(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A hunt card's spots on the map, in order (joined by a trail line): spot 1 is the start. */
export function huntMarkers(hunt: HuntDraft): AgentMarker[] {
  return [
    ...hunt.spots.map((s, i) => {
      const end = i === hunt.spots.length - 1;
      return {
        id: `hunt-spot-${i + 1}`,
        lat: s.lat,
        lng: s.lng,
        title: `${i + 1}. ${s.title}${i === 0 ? ", the start" : end ? ", the end" : ""}`,
        kind: "pin" as const,
        piece: { index: i, count: hunt.spots.length, end },
      };
    }),
  ];
}
