import type { AssistantPage } from "@wadzzo/agent-contract";

import { CATALOGUE, type CatalogueEntry } from "./catalogue";

const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);

/**
 * The catalogue functions that match plain words ("store items", "ai credits"), best first: one
 * point per word found in the title or its words, one more when it is on the page the person is on.
 * Ties keep the catalogue's order. Nothing matching any word → [].
 */
export function findActions(what: string, area?: AssistantPage, limit = 8): CatalogueEntry[] {
  const want = tokens(what);
  if (want.length === 0) return [];
  return CATALOGUE.map((e, i) => {
    const have = new Set(tokens([e.title, ...e.words].join(" ")));
    const hits = want.filter(
      (w) =>
        have.has(w) || [...have].some((h) => h.startsWith(w) || (w.startsWith(h) && h.length > 3)),
    ).length;
    return { e, i, score: hits === 0 ? 0 : hits + (area && e.area === area ? 1 : 0) };
  })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.e);
}
