import { useEffect } from "react";

import type { LatLng } from "@wadzzo/geo/map-geometry";

import { useHuntMaker } from "~/features/hunts/maker-store";
import { isLocked, tapHuntMap, useMakerTool } from "~/features/hunts/maker-tool";

/**
 * The places the brand tapped for the assistant, waiting for the hunt maker (docs/assistant):
 * "Open the hunt maker" hands them over, and the new hunt gets them as its start and spots.
 */
let handed: LatLng[] | null = null;

export function handHuntSpots(points: LatLng[] | null) {
  handed = points?.length ? points : null;
}

/**
 * Puts the handed places into the open hunt maker, once: the first is the start, the rest are
 * spots, as if tapped. Only into a hunt with no places yet that can change. True when placed.
 */
export function placeHandedSpots(): boolean {
  const { page, draft, meta } = useHuntMaker.getState();
  if (!handed || !page) return false;
  const points = handed;
  handed = null;
  if (draft.start || draft.spots.length || isLocked(meta.status)) return false;
  useMakerTool.getState().setTool("spot");
  for (const p of points) tapHuntMap(p);
  useMakerTool.getState().setTool("move");
  return true;
}

/** Places handed spots as soon as the hunt maker opens (mounted with the map's assistant). */
export function useHuntHandoff() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // After the maker settles: it may open its draft more than once while mounting.
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(placeHandedSpots, 50);
    };
    later();
    const stop = useHuntMaker.subscribe((s, prev) => {
      if (s.page && s.page !== prev.page) later();
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
}
