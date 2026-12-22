import { create } from "zustand";

import type { DrawingKind } from "@wadzzo/geo/hunt-paper";
import type { LatLng } from "@wadzzo/geo/map-geometry";
import type { HuntStatus } from "@wadzzo/schemas/hunt";

import { addDrawing, addSpot, placeStart, useHuntMaker, type HuntDraft } from "./maker-store";

/** What a click on the map does while the hunt card is open on /pins (docs/hunts). */
export type MakerTool = "move" | "spot" | DrawingKind;

export const useMakerTool = create<{ tool: MakerTool; setTool: (tool: MakerTool) => void }>(
  (set) => ({ tool: "spot", setTool: (tool) => set({ tool }) }),
);

/** A live or ended hunt's map can't change. */
export const isLocked = (status: HuntStatus) => status === "LIVE" || status === "ENDED";

/** The tool a hunt opens with: Add spot for a new one, Move once it has spots or can't change. */
export const firstTool = (d: HuntDraft, status: HuntStatus): MakerTool =>
  isLocked(status) || d.spots.length ? "move" : "spot";

/**
 * A click on the ground (not on a spot, line dot or drawing): with Add spot it places the start
 * first and then the next spot; with a drawing tool it places that drawing; with Move it lets go
 * of what is picked.
 */
export function tapHuntMap(at: LatLng) {
  const { page, meta, draft, change, pick } = useHuntMaker.getState();
  if (!page || isLocked(meta.status)) return;
  const { tool } = useMakerTool.getState();
  if (tool === "move") return pick(null);
  if (tool !== "spot")
    return change((d) => addDrawing(d, tool, at), {
      kind: "drawing",
      index: draft.drawings.length,
    });
  if (!draft.start) return change((d) => placeStart(d, at), { kind: "start" });
  change((d) => addSpot(d, at), { kind: "spot", index: draft.spots.length });
}
