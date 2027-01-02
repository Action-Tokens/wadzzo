import { create } from "zustand";

/**
 * How many shovel strokes each hunt spot has had on this visit to the camera (docs/hunts), by pin.
 * The hole stays as it is when the fan looks away, and a piece already dug out whose collect didn't
 * go through is only tried again, never dug again.
 */
export const useDigging = create<{
  strokes: Record<string, number>;
  stroke: (pinId: string) => void;
  clear: () => void;
}>((set) => ({
  strokes: {},
  stroke: (pinId) =>
    set((s) => ({ strokes: { ...s.strokes, [pinId]: (s.strokes[pinId] ?? 0) + 1 } })),
  clear: () => set({ strokes: {} }),
}));
