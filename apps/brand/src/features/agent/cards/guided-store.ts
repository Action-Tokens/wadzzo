import { create } from "zustand";

import type { CardField } from "@wadzzo/agent-contract";

/**
 * Where the brand is in a change's questions (docs/assistant, "Guided questions"). Kept in the
 * browser only: a reload starts the questions again from the AI's values; nothing is saved
 * until the summary's button.
 */
export type GuidedState = {
  /** The boxes asked, in order. */
  keys: string[];
  /** The question asked now (an index into `keys`). */
  at: number;
  answers: Record<string, unknown>;
  skipped: string[];
  /** Asking one again from the summary: its answer goes straight back to the summary. */
  editing: boolean;
  /** Every question answered or skipped: the summary shows. */
  done: boolean;
};

export type GuidedEvent =
  | { type: "answer"; value: unknown }
  | { type: "skip" }
  | { type: "skipRest" }
  | { type: "back" }
  | { type: "edit"; key: string };

export function startGuided(keys: string[]): GuidedState {
  return { keys, at: 0, answers: {}, skipped: [], editing: false, done: keys.length === 0 };
}

function next(s: GuidedState): GuidedState {
  const at = s.at + 1;
  return s.editing || at >= s.keys.length
    ? { ...s, at: Math.min(at, s.keys.length - 1), editing: false, done: true }
    : { ...s, at };
}

export function guidedStep(s: GuidedState, e: GuidedEvent): GuidedState {
  const key = s.keys[s.at];
  switch (e.type) {
    case "answer":
      if (key === undefined) return s;
      return next({
        ...s,
        answers: { ...s.answers, [key]: e.value },
        skipped: s.skipped.filter((k) => k !== key),
      });
    case "skip":
      if (key === undefined) return s;
      return next({
        ...s,
        answers: { ...s.answers, [key]: undefined },
        skipped: s.skipped.includes(key) ? s.skipped : [...s.skipped, key],
      });
    case "skipRest": {
      const rest = s.keys.slice(s.at).filter((k) => !s.skipped.includes(k));
      return { ...s, skipped: [...s.skipped, ...rest], editing: false, done: true };
    }
    case "back":
      return { ...s, at: Math.max(0, s.done ? s.keys.length - 1 : s.at - 1), done: false };
    case "edit": {
      const keys = s.keys.includes(e.key) ? s.keys : [...s.keys, e.key];
      return { ...s, keys, at: keys.indexOf(e.key), editing: true, done: false };
    }
  }
}

/** "Skip the rest": every question left is optional, and more than one is left. */
export function canSkipRest(s: GuidedState, fields: CardField[]): boolean {
  const left = s.keys.slice(s.at);
  return (
    !s.done &&
    left.length > 1 &&
    left.every((k) => fields.find((f) => f.key === k)?.required === false)
  );
}

type Store = {
  byAction: Record<string, GuidedState>;
  /** Starts a change's questions; keeps the progress it already has. */
  start: (actionId: string, keys: string[]) => void;
  step: (actionId: string, e: GuidedEvent) => void;
};

export const useGuided = create<Store>((set) => ({
  byAction: {},
  start: (actionId, keys) =>
    set((s) =>
      s.byAction[actionId] ? s : { byAction: { ...s.byAction, [actionId]: startGuided(keys) } },
    ),
  step: (actionId, e) =>
    set((s) => {
      const now = s.byAction[actionId];
      return now ? { byAction: { ...s.byAction, [actionId]: guidedStep(now, e) } } : s;
    }),
}));
