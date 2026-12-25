// The map maker's working copy (docs/hunts): the whole hunt is held here while the brand works on
// it, with undo for the map, and saved in one call. Nothing reaches the server until it is saved.

import { create } from "zustand";

import type { DrawingKind, HuntBend, HuntDrawing } from "@wadzzo/geo/hunt-paper";
import type { LatLng } from "@wadzzo/geo/map-geometry";
import {
  MAX_HUNT_SPOTS,
  type HuntOrder,
  type HuntRewardInput,
  type HuntStatus,
  type SaveHuntInput,
} from "@wadzzo/schemas/hunt";
import { DEFAULT_PIN_LOOK } from "@wadzzo/schemas/pin-look";

import type { PinLookValue } from "~/features/pins/look/pin-look-section";
import type { RouterOutputs } from "~/utils/api";

/** A hunt as the portal's routes return it. */
export type HuntView = RouterOutputs["maps"]["hunt"]["get"];

export type DraftSpot = LatLng & {
  /** Its name in the maker: stays the same when spots move or are saved. */
  key: string;
  /** Its pin, once saved. */
  id?: string;
  /** Empty: named by its place ("Spot 3"). */
  title: string;
  image: string | null;
  clue: string;
  /** How its pin is drawn on the map: a built-in shape or one of the brand's own. */
  look: PinLookValue;
};

export type HuntDraft = {
  title: string;
  description: string;
  coverImage: string | null;
  /** Whether fans must find the spots in order, or may collect them in any order. */
  order: HuntOrder;
  startDate: Date;
  endDate: Date;
  /** In order. Spot 1 is where fans begin and the last one is the end: no extra start point. */
  spots: DraftSpot[];
  /** `bends[i]` is the line to spot i; `bends[0]` is always straight (nothing comes before spot 1). */
  bends: HuntBend[];
  drawings: HuntDrawing[];
  /** The paper map's picture, and what it shows (`pictureKey`). */
  mapImage: string | null;
  pictureOf: string | null;
  reward: HuntRewardInput | null;
  /** How many fans can play; null = no limit. */
  maxPlayers: number | null;
};

export type HuntMeta = {
  id?: string;
  creatorId?: string;
  updatedAt?: Date;
  status: HuntStatus;
  reviewNote?: string | null;
};

/** What is picked on the map. */
export type Picked = { kind: "spot" | "line" | "drawing"; index: number } | null;

const STRAIGHT: HuntBend = [0, 0];
const MONTH = 30 * 86_400_000;

export function newDraft(): HuntDraft {
  const startDate = new Date();
  return {
    title: "",
    description: "",
    coverImage: null,
    order: "ORDERED",
    startDate,
    endDate: new Date(startDate.getTime() + MONTH),
    spots: [],
    bends: [],
    drawings: [],
    mapImage: null,
    pictureOf: null,
    reward: null,
    maxPlayers: null,
  };
}

/** A saved hunt, opened for editing. */
export function toDraft(h: HuntView): HuntDraft {
  return {
    title: h.title,
    description: h.description ?? "",
    coverImage: h.coverImage,
    order: h.order,
    startDate: new Date(h.startDate),
    endDate: new Date(h.endDate),
    spots: h.spots.map((s, i) => ({
      key: s.id ?? crypto.randomUUID(),
      id: s.id ?? undefined,
      title: s.title === spotName(i) ? "" : s.title,
      image: s.image,
      clue: s.clue ?? "",
      look: { ...DEFAULT_PIN_LOOK, ...s.look, shape: s.look.shape ?? DEFAULT_PIN_LOOK.shape },
      lat: s.lat,
      lng: s.lng,
    })),
    // An older hunt's separate start is dropped: spot 1 is the start, so nothing bends before it.
    bends: h.spots.map((_, i) => (i ? (h.map?.bends[i] ?? STRAIGHT) : STRAIGHT)),
    drawings: h.map?.drawings ?? [],
    mapImage: h.mapImage,
    pictureOf: h.map?.pictureOf ?? null,
    reward: h.reward ? { assetId: h.reward.asset.id, limit: h.reward.limit } : null,
    maxPlayers: h.maxPlayers ?? null,
  };
}

export const spotName = (index: number) => `Spot ${index + 1}`;

/** What saving sends. */
export function toInput(
  d: HuntDraft,
  meta: Pick<HuntMeta, "id" | "creatorId" | "updatedAt">,
): SaveHuntInput {
  return {
    id: meta.id,
    creatorId: meta.creatorId,
    updatedAt: meta.updatedAt,
    title: d.title.trim() || "Untitled hunt",
    description: d.description.trim() || null,
    coverImage: d.coverImage,
    order: d.order,
    startDate: d.startDate,
    endDate: d.endDate,
    spots: d.spots.map((s, i) => ({
      id: s.id,
      title: s.title.trim() || spotName(i),
      image: s.image,
      clue: s.clue.trim() || null,
      look: s.look,
      lat: s.lat,
      lng: s.lng,
    })),
    map: { v: 1, start: huntStart(d), bends: d.bends, drawings: d.drawings, pictureOf: d.pictureOf },
    mapImage: d.mapImage,
    reward: d.reward,
    maxPlayers: d.maxPlayers,
  };
}

// ── Changes to the map (each returns a new draft) ─────────────────────────

/** Where fans begin: spot 1 (null until there is one). Saved as the map's start. */
export function huntStart(d: Pick<HuntDraft, "spots">): LatLng | null {
  const first = d.spots[0];
  return first ? { lat: first.lat, lng: first.lng } : null;
}

export function addSpot(d: HuntDraft, at: LatLng): HuntDraft {
  if (d.spots.length >= MAX_HUNT_SPOTS) return d;
  const spot: DraftSpot = {
    key: crypto.randomUUID(),
    title: "",
    image: null,
    clue: "",
    // Spots of one hunt usually look alike.
    look: d.spots[d.spots.length - 1]?.look ?? DEFAULT_PIN_LOOK,
    ...at,
  };
  return { ...d, spots: [...d.spots, spot], bends: [...d.bends, STRAIGHT] };
}

export const placeSpot = (d: HuntDraft, index: number, at: LatLng): HuntDraft => ({
  ...d,
  spots: d.spots.map((s, i) => (i === index ? { ...s, ...at } : s)),
});

const withBends = (d: HuntDraft, from: number, to: number, bend: HuntBend) =>
  d.bends.map((b, i) => (i >= from && i <= to ? bend : b));

/** Bends the line to spot `index` so its middle is at `at`. */
export function bendLine(d: HuntDraft, index: number, at: LatLng): HuntDraft {
  // Line 0 would come before spot 1, which is the start: there is nothing to bend.
  const a = index ? d.spots[index - 1] : null;
  const b = d.spots[index];
  if (!a || !b) return d;
  const bend: HuntBend = [at.lng - (a.lng + b.lng) / 2, at.lat - (a.lat + b.lat) / 2];
  return { ...d, bends: withBends(d, index, index, bend) };
}

export const straighten = (d: HuntDraft, index: number): HuntDraft => ({
  ...d,
  bends: withBends(d, index, index, STRAIGHT),
});

/** Removes a spot. The line that then joins its neighbours is a new one, so it is straight. */
export function removeSpot(d: HuntDraft, index: number): HuntDraft {
  const left = {
    ...d,
    spots: d.spots.filter((_, i) => i !== index),
    bends: d.bends.filter((_, i) => i !== index),
  };
  return straighten(left, index);
}

/** Moves a spot to another place in the order. Lines that now join other spots are straight. */
export function moveSpot(d: HuntDraft, from: number, to: number): HuntDraft {
  if (to < 0 || to >= d.spots.length || from === to) return d;
  const spots = [...d.spots];
  spots.splice(to, 0, ...spots.splice(from, 1));
  return {
    ...d,
    spots,
    bends: withBends(d, Math.min(from, to), Math.max(from, to) + 1, STRAIGHT),
  };
}

export const addDrawing = (d: HuntDraft, kind: DrawingKind, at: LatLng): HuntDraft => ({
  ...d,
  drawings: [...d.drawings, { kind, at }],
});
export const placeDrawing = (d: HuntDraft, index: number, at: LatLng): HuntDraft => ({
  ...d,
  drawings: d.drawings.map((x, i) => (i === index ? { ...x, at } : x)),
});
export const removeDrawing = (d: HuntDraft, index: number): HuntDraft => ({
  ...d,
  drawings: d.drawings.filter((_, i) => i !== index),
});

// ── The store ─────────────────────────────────────────────────────────────

/** What undo goes back over: the map. Words are left to the text boxes. */
type MapPart = Pick<HuntDraft, "spots" | "bends" | "drawings">;
const mapPart = ({ spots, bends, drawings }: HuntDraft): MapPart => ({
  spots,
  bends,
  drawings,
});

/** An earlier map, with the words and pins its spots have now. */
function restore(d: HuntDraft, part: MapPart): HuntDraft {
  const now = new Map(d.spots.map((s) => [s.key, s]));
  return {
    ...d,
    ...part,
    spots: part.spots.map((s) => ({ ...s, ...now.get(s.key), lat: s.lat, lng: s.lng })),
  };
}

const MAX_HISTORY = 60;

type MakerState = {
  /** Which open page the draft belongs to. */
  page: string | null;
  draft: HuntDraft;
  meta: HuntMeta;
  picked: Picked;
  /** Nothing to save. */
  clean: boolean;
  past: MapPart[];
  future: MapPart[];
  open: (draft: HuntDraft, meta: HuntMeta, page?: string) => void;
  pick: (picked: Picked) => void;
  /** One undoable change to the map. */
  change: (fn: (d: HuntDraft) => HuntDraft, picked?: Picked) => void;
  /** A drag: one undo step, however many moves it takes. */
  startDrag: () => void;
  drag: (fn: (d: HuntDraft) => HuntDraft) => void;
  /** Words, dates, pictures and the reward. */
  edit: (patch: Partial<Omit<HuntDraft, keyof MapPart>>) => void;
  editSpot: (
    key: string,
    patch: Partial<Pick<DraftSpot, "title" | "image" | "clue" | "look">>,
  ) => void;
  undo: () => void;
  redo: () => void;
  /** After a save of `sent`: the server's ids. Anything typed meanwhile is kept, unsaved. */
  saved: (
    sent: HuntDraft,
    now: { id: string; status: HuntStatus; updatedAt: Date; spotIds: (string | null)[] },
  ) => void;
};

export const useHuntMaker = create<MakerState>((set) => ({
  page: null,
  draft: newDraft(),
  meta: { status: "DRAFT" },
  picked: null,
  clean: true,
  past: [],
  future: [],
  open: (draft, meta, page) =>
    set({ page, draft, meta, picked: null, clean: true, past: [], future: [] }),
  pick: (picked) => set({ picked }),
  change: (fn, picked) =>
    set((s) => {
      const draft = fn(s.draft);
      if (draft === s.draft) return s;
      return {
        draft,
        picked: picked === undefined ? s.picked : picked,
        clean: false,
        past: [...s.past, mapPart(s.draft)].slice(-MAX_HISTORY),
        future: [],
      };
    }),
  startDrag: () =>
    set((s) => ({ past: [...s.past, mapPart(s.draft)].slice(-MAX_HISTORY), future: [] })),
  drag: (fn) => set((s) => ({ draft: fn(s.draft), clean: false })),
  edit: (patch) => set((s) => ({ draft: { ...s.draft, ...patch }, clean: false })),
  editSpot: (key, patch) =>
    set((s) => ({
      draft: {
        ...s.draft,
        spots: s.draft.spots.map((x) => (x.key === key ? { ...x, ...patch } : x)),
      },
      clean: false,
    })),
  undo: () =>
    set((s) => {
      const part = s.past[s.past.length - 1];
      if (!part) return s;
      return {
        draft: restore(s.draft, part),
        past: s.past.slice(0, -1),
        future: [mapPart(s.draft), ...s.future],
        picked: null,
        clean: false,
      };
    }),
  redo: () =>
    set((s) => {
      const [part, ...future] = s.future;
      if (!part) return s;
      return {
        draft: restore(s.draft, part),
        past: [...s.past, mapPart(s.draft)],
        future,
        picked: null,
        clean: false,
      };
    }),
  saved: (sent, { spotIds, ...now }) =>
    set((s) => {
      const ids = new Map(sent.spots.map((x, i) => [x.key, spotIds[i] ?? undefined]));
      // Spots that were deleted from the hunt have no pin any more, so undo must not name it.
      const adopt = <T extends MapPart>(d: T): T => ({
        ...d,
        spots: d.spots.map((x) => ({ ...x, id: ids.get(x.key) })),
      });
      return {
        draft: adopt(s.draft),
        past: s.past.map(adopt),
        future: s.future.map(adopt),
        clean: s.draft === sent,
        meta: { ...s.meta, ...now, reviewNote: null },
      };
    }),
}));
