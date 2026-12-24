import { create } from "zustand";

type Point = { lat: number; lng: number };

/**
 * Taps on the map for the assistant's "tap the map" card (docs/assistant). While `active`, a map
 * click adds a point here instead of opening a new-pin card. `finish` hands the points over once.
 */
/**
 * The card asking: which message and block it is (to answer it), its question, and whether the
 * taps are a hunt's start and spots (`trail`: joined in order on the map).
 */
type About = { messageId: string; question: string; trail?: boolean };

export const useMapPick = create<{
  active: ({ blockId: string; max: number } & Partial<About>) | null;
  points: Point[];
  start: (blockId: string, max: number, about?: About) => void;
  add: (point: Point) => void;
  undo: () => void;
  finish: () => Point[];
  cancel: () => void;
}>((set, get) => ({
  active: null,
  points: [],
  start: (blockId, max, about) => set({ active: { blockId, max, ...about }, points: [] }),
  add: (point) =>
    set((s) => (s.active && s.points.length < s.active.max ? { points: [...s.points, point] } : s)),
  undo: () => set((s) => ({ points: s.points.slice(0, -1) })),
  finish: () => {
    const { active, points } = get();
    set({ active: null, points: [] });
    return active ? points : [];
  },
  cancel: () => set({ active: null, points: [] }),
}));

/** A hunt's taps as a line, [lng, lat] in order; null until there are two (or not a hunt). */
export function pickTrail(s: {
  active: { trail?: boolean } | null;
  points: Point[];
}): [number, number][] | null {
  if (!s.active?.trail || s.points.length < 2) return null;
  return s.points.map((p) => [p.lng, p.lat]);
}

/** A hunt card's stops joined in order on the map (`useAgentMap`'s `trail`); null otherwise. */
export function shownTrail(s: {
  trail: boolean;
  markers: { lat: number; lng: number }[];
}): [number, number][] | null {
  if (!s.trail || s.markers.length < 2) return null;
  return s.markers.map((m) => [m.lng, m.lat]);
}

/**
 * What the map shows after the chat changed: the newest answer's places; else, in the same chat,
 * the places already shown; in another chat (a new one, or a past one), none.
 */
export function mapAfter(s: {
  before: string | null;
  now: string | null;
  hasPlaces: boolean;
}): "show" | "keep" | "clear" {
  if (s.hasPlaces) return "show";
  return s.before === s.now ? "keep" : "clear";
}

/**
 * A hunt card whose hunt was made: the saved hunt is drawn with every hunt on the map, so the
 * chat no longer draws its own preview of it.
 */
export function madeHunt(
  block: { kind: string; actionId?: string; action?: { type: string } },
  actions: Record<string, { status: string } | undefined>,
): boolean {
  return (
    block.kind === "proposal" &&
    block.action?.type === "create_hunt" &&
    actions[block.actionId ?? ""]?.status === "done"
  );
}
