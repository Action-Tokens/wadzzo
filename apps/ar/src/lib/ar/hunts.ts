import { keepPreviousData } from "@tanstack/react-query";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { AR_VISIBLE_RADIUS, distanceMeters } from "@wadzzo/ar-core/ar/geo";
import { pinStatus } from "@wadzzo/ar-core/ar/rarity";
import type { ArPin, Coords, PinStatus } from "@wadzzo/ar-core/ar/types";
import { formatDistance } from "@wadzzo/platform/units";

import { api, type RouterOutputs } from "~/utils/api";

/** A treasure hunt as the fan app gets it (`hunts.get` / `nearby`): map, spots, my progress. */
export type FanHunt = RouterOutputs["hunts"]["get"];
export type FanHuntSpot = FanHunt["spots"][number];

type Point = { lat: number; lng: number };

/**
 * The hunt opened last (docs/hunts): the camera view shows this one when the fan is standing in
 * more than one. Kept between visits, so a walk can pause and resume.
 */
export const useFollowHunt = create<{
  huntId: string | null;
  /** Hunts whose "Hunt complete!" screen was shown, so it shows once each. */
  celebrated: string[];
  follow: (id: string) => void;
  markCelebrated: (id: string) => void;
}>()(
  persist(
    (set) => ({
      huntId: null,
      celebrated: [],
      follow: (huntId) => set({ huntId }),
      markCelebrated: (id) =>
        set((s) => ({ celebrated: [...s.celebrated.filter((x) => x !== id), id].slice(-50) })),
    }),
    { name: "wadzzo-ar-follow-hunt" },
  ),
);

export const distanceLabel = (m: number) => formatDistance(m);

/**
 * A spot the fan may collect now: not found, still standing, and not waiting for another one
 * (`lockReason` is set by the server and follows the hunt's order: in order, or any order).
 */
export const openSpot = (s: FanHuntSpot) => !s.done && !s.unavailable && !s.lockReason;

/**
 * The spot to find next, or null when every one is found. In order: the first one not found. In
 * any order: the nearest one not found (from `at`), else the first one not found.
 */
export function nextSpot(
  h: Pick<FanHunt, "spots"> & { order?: FanHunt["order"] },
  at: Point | null = null,
): FanHuntSpot | null {
  const left = h.spots.filter((s) => !s.done);
  if (h.order !== "ANY" || !at || left.length < 2) return left[0] ?? null;
  const open = left.filter((s) => !s.unavailable);
  return (open.length ? open : left).reduce((a, b) =>
    distanceMeters(at, b) < distanceMeters(at, a) ? b : a,
  );
}

/** How far outside a hunt's own edge still counts as being in it. */
const EDGE_METRES = 250;
const METRES_PER_DEGREE = 111_320;

export function insideHunt({ bounds: b }: Pick<FanHunt, "bounds">, at: Point) {
  const lat = EDGE_METRES / METRES_PER_DEGREE;
  const lng = lat / Math.max(Math.cos((at.lat * Math.PI) / 180), 0.01);
  return (
    at.lat >= b.minLat - lat &&
    at.lat <= b.maxLat + lat &&
    at.lng >= b.minLng - lng &&
    at.lng <= b.maxLng + lng
  );
}

/** The hunts the fan joined, hasn't finished and is standing in. */
export const huntsHere = (hunts: FanHunt[], at: Point | null) =>
  hunts.filter(
    (h) => at && h.run && !h.ended && !h.progress.complete && nextSpot(h, at) && insideHunt(h, at),
  );

/**
 * The one of them whose clue and puzzle the camera view shows. In two at once: the one opened or
 * chosen last, else the one with the nearer next spot.
 */
export function activeHunt(hunts: FanHunt[], at: Point | null, opened: string | null) {
  if (!at) return null;
  const mine = huntsHere(hunts, at);
  return (
    mine.find((h) => h.id === opened) ??
    mine.sort(
      (a, b) => distanceMeters(at, nextSpot(a, at)!) - distanceMeters(at, nextSpot(b, at)!),
    )[0] ??
    null
  );
}

/** A hunt's next spot in the camera view: which piece of which puzzle it is. */
export type HuntPiece = {
  coverImage: string | null;
  /** 0-based, of `count`. */
  index: number;
  count: number;
  title: string;
  /** Being played: the clue is on screen, so the piece needs no card of its own. */
  joined: boolean;
};

/**
 * How hunt spots appear in the camera view: each spot the fan may collect now as its puzzle piece
 * (`pieces`, by pin id): the next one of a hunt in order, every one not found of a hunt in any
 * order. Every other spot not at all (`hidden`). A spot already found that the camera was opened
 * for (`focusPinId`, from the collection) is its piece too, to look at again.
 */
export function piecesInAr(hunts: FanHunt[], focusPinId: string | null = null) {
  const pieces = new Map<string, HuntPiece>();
  const hidden = new Set<string>();
  for (const h of hunts) {
    for (const s of h.spots) {
      if (!s.pinId) continue;
      if ((!h.ended && openSpot(s)) || (s.pinId === focusPinId && s.done))
        pieces.set(s.pinId, {
          coverImage: h.coverImage,
          index: s.position - 1,
          count: h.spots.length,
          title: h.title,
          joined: Boolean(h.run),
        });
      else hidden.add(s.pinId);
    }
  }
  return { pieces, hidden };
}

/**
 * The pins the camera view draws: the discovery pins, less hunt spots, plus each hunt's next spot
 * as its piece (from every pin, whatever the viewer's filters). A hunt spot is never a coin: until
 * the hunts around have loaded, or if they fail, it isn't drawn at all. `focusPinId` (`?pin=`)
 * revisits one regular pin, collected or not; a hunt spot only as its piece (`piecesInAr`).
 */
export function pinsInCamera({
  discovery,
  all,
  focusPinId,
  pieces,
  hidden,
}: {
  discovery: ArPin[];
  all: ArPin[];
  focusPinId: string | null;
  pieces: Map<string, HuntPiece>;
  hidden: Set<string>;
}) {
  const isSpot = (p: ArPin) => Boolean(p.hunt) || pieces.has(p.id) || hidden.has(p.id);
  const open = (p: ArPin) =>
    p.id === focusPinId ? !isSpot(p) || pieces.has(p.id) : !p.locked && !p.collected;
  return [
    ...discovery.filter((p) => !isSpot(p) && open(p)),
    ...all.filter((p) => pieces.has(p.id) && open(p)),
  ];
}

/** A pin is let go only this far past the edge, so unsteady GPS doesn't make it come and go. */
const LET_GO_M = 20;

/**
 * Of those, the ones near enough to show; `shown` are those there already. `?pin=` shows its one
 * pin from anywhere.
 */
export function pinsInSight(
  pins: ArPin[],
  fix: Coords | null,
  focusPinId: string | null,
  shown: ReadonlySet<string> = new Set(),
) {
  return pins.filter((p) => {
    if (p.id === focusPinId) return true;
    const reach = AR_VISIBLE_RADIUS + (shown.has(p.id) ? LET_GO_M : 0);
    return fix !== null && distanceMeters(fix, p) <= reach;
  });
}

/** How a hunt spot that isn't the fan's next one reads: locked, unless found or over already. */
export function waitingStatus(pin: ArPin): PinStatus {
  const status = pinStatus(pin);
  return status === "collectible" ? "locked" : status;
}

/**
 * The hunt spots the map holds back (docs/hunts): every one but the fan's next spot of its hunt
 * (`pieces`, from `piecesInAr`). They don't buzz, aren't "in range" and are never auto-collected;
 * before the hunts around have loaded, none is offered.
 */
export function waitingSpots(pins: ArPin[], pieces: Map<string, HuntPiece>) {
  return new Set(pins.filter((p) => p.hunt && !pieces.has(p.id)).map((p) => p.id));
}

/**
 * Live hunts around the fan, with their progress. Asked for by the rounded place (about 1 km), so
 * walking doesn't ask again at every step.
 */
export function useHuntsAround(at: Point | null) {
  return api.hunts.nearby.useQuery(
    {
      lat: at ? Number(at.lat.toFixed(2)) : 0,
      lng: at ? Number(at.lng.toFixed(2)) : 0,
      radiusKm: 25,
    },
    { enabled: Boolean(at), staleTime: 60_000, placeholderData: keepPreviousData },
  );
}
