import { z } from "zod";

import { DRAWING_KINDS, huntSections, pictureKey, type HuntPicture } from "@wadzzo/geo/hunt-paper";

import { BADWORDS } from "./banned-word";
import { DEFAULT_SHAPE, pinLookInputSchema } from "./pin-look";

/**
 * Treasure hunts (docs/hunts): what a brand may save, what must be ready before review, what may
 * still change once live, and how a fan's progress is worked out. Shared by the brand portal,
 * the fan apps and the API, so every side applies the same rules.
 */

/** In order: a spot opens once the one before it is collected. Any order: every spot is open. */
export const HUNT_ORDERS = ["ORDERED", "ANY"] as const;
export type HuntOrder = (typeof HUNT_ORDERS)[number];

export const HUNT_STATUSES = ["DRAFT", "PENDING", "LIVE", "ENDED"] as const;
export type HuntStatus = (typeof HUNT_STATUSES)[number];

export const MIN_HUNT_SPOTS = 2;
export const MAX_HUNT_SPOTS = 25;
/** What the map maker suggests. */
export const SUGGESTED_HUNT_SPOTS = { from: 5, to: 9 };
/** The name is written on the paper map, so it has to fit. */
export const MAX_HUNT_TITLE = 22;
export const MAX_CLUE = 280;
/** Hunts one brand may keep (drafts included). */
export const MAX_HUNTS_PER_BRAND = 200;
/** The most fans a hunt's player limit may name. */
export const MAX_HUNT_PLAYERS = 1_000_000;
const MAX_DRAWINGS = 60;

export const HUNT_STATUS_LABEL: Record<HuntStatus, string> = {
  DRAFT: "Draft",
  PENDING: "In review",
  LIVE: "Live",
  ENDED: "Ended",
};

const clean = (v: string) => !BADWORDS.some((w) => v.includes(w));
const BANNED = "Input contains banned words.";

const point = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/** The paper map as the brand made it (`Hunt.huntMap`). */
export const huntMapSchema = z.object({
  v: z.literal(1),
  /** Where fans begin; null until it is placed. */
  start: point.nullable(),
  /** Line i goes to spot i: how far its middle is pulled from straight, [lng, lat] degrees. */
  bends: z
    .array(z.tuple([z.number().min(-5).max(5), z.number().min(-5).max(5)]))
    .max(MAX_HUNT_SPOTS),
  drawings: z.array(z.object({ kind: z.enum(DRAWING_KINDS), at: point })).max(MAX_DRAWINGS),
  /** What the saved picture shows (`pictureKey`); null = no picture made yet. */
  pictureOf: z.string().max(40).nullable().default(null),
});
export type HuntMap = z.infer<typeof huntMapSchema>;

/**
 * The map of a hunt made in the brand assistant's chat (docs/assistant): straight lines, no
 * drawings. The browser draws its picture and the server saves it from this same map, so the
 * picture's key (`pictureKey`) matches and the hunt can go to review.
 */
export function plainHuntMap(
  start: { lat: number; lng: number },
  spotCount: number,
  pictureOf: string | null = null,
): HuntMap {
  return {
    v: 1,
    start,
    bends: Array.from({ length: spotCount }, () => [0, 0] as [number, number]),
    drawings: [],
    pictureOf,
  };
}

/** A stored map, or null when there is none (or it can't be read). */
export function readHuntMap(raw: unknown): HuntMap | null {
  return huntMapSchema.safeParse(raw).data ?? null;
}

export const huntSpotSchema = point.extend({
  /** The pin this spot is; absent for one that isn't saved yet. */
  id: z.string().min(1).optional(),
  title: z.string().trim().min(1, "Give the spot a name").max(120).refine(clean, BANNED),
  image: z.url().nullish(),
  clue: z.string().trim().max(MAX_CLUE).nullish(),
  /** How its pin is drawn on maps (shape, picture, colour); absent keeps what it has. */
  look: pinLookInputSchema.optional(),
});
export type HuntSpotInput = z.infer<typeof huntSpotSchema>;

export const huntRewardSchema = z.object({
  /** The brand's asset fans get for finishing. */
  assetId: z.number().int().positive(),
  /** How many fans can claim it. */
  limit: z.number().int().min(1).max(100_000),
});
export type HuntRewardInput = z.infer<typeof huntRewardSchema>;

/** One save of the whole hunt. The map maker keeps everything locally and sends it at once. */
export const saveHuntSchema = z
  .object({
    /** Absent: a new hunt. */
    id: z.string().optional(),
    /** The brand (admins build for any brand). */
    creatorId: z.string().optional(),
    /** What the client last loaded; a newer save by someone else is refused. */
    updatedAt: z.coerce.date().optional(),
    title: z
      .string()
      .trim()
      .min(1, "Give the hunt a title")
      .max(MAX_HUNT_TITLE, `Keep the title to ${MAX_HUNT_TITLE} characters: it goes on the map`)
      .refine(clean, BANNED),
    description: z.string().trim().max(2000).nullish(),
    coverImage: z.url().nullish(),
    order: z.enum(HUNT_ORDERS).default("ORDERED"),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    /** In order; the last one is the end. */
    spots: z.array(huntSpotSchema).max(MAX_HUNT_SPOTS, `At most ${MAX_HUNT_SPOTS} spots`),
    map: huntMapSchema,
    /** The paper map's picture on S3. */
    mapImage: z.url().nullish(),
    reward: huntRewardSchema.nullish(),
    /** How many fans can play; null = no limit. */
    maxPlayers: z
      .number()
      .int()
      .min(1, "Let at least 1 fan play")
      .max(MAX_HUNT_PLAYERS, `At most ${MAX_HUNT_PLAYERS.toLocaleString("en")} fans`)
      .nullish(),
  })
  .superRefine((h, ctx) => {
    if (h.endDate <= h.startDate)
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "The end must be after the start",
      });
    const ids = h.spots.flatMap((s) => (s.id ? [s.id] : []));
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: "custom",
        path: ["spots"],
        message: "A spot can be in a hunt only once",
      });
  });
export type SaveHuntInput = z.infer<typeof saveHuntSchema>;

type Drawn = {
  title: string;
  spots: { lat: number; lng: number }[];
  map: HuntMap | null;
};

/** What the paper picture shows for this hunt; null until the start is placed. */
export function huntPicture(h: Drawn): HuntPicture | null {
  if (!h.map?.start) return null;
  return {
    title: h.title,
    start: h.map.start,
    spots: h.spots.map(({ lat, lng }) => ({ lat, lng })),
    bends: h.map.bends,
    drawings: h.map.drawings,
  };
}

/** The lines as they are drawn on maps: one per spot, the first from the start. */
export function huntPath(h: Drawn) {
  return h.map?.start ? huntSections(h.map.start, h.spots, h.map.bends) : [];
}

const listed = (n: number[]) =>
  n.length < 2 ? `${n[0]}` : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;

/** What is still missing before a hunt can go to review (a draft may be incomplete). */
export function submitProblems(
  h: Omit<Drawn, "spots"> & {
    coverImage?: string | null;
    mapImage?: string | null;
    endDate: Date;
    spots: { lat: number; lng: number; clue?: string | null }[];
  },
): string[] {
  const problems: string[] = [];
  if (h.spots.length < MIN_HUNT_SPOTS) problems.push(`Add at least ${MIN_HUNT_SPOTS} spots`);
  if (!h.coverImage) problems.push("Upload a cover image");
  const noClue = h.spots.flatMap((s, i) => (s.clue?.trim() ? [] : [i + 1]));
  if (noClue.length)
    problems.push(`Write a clue for spot${noClue.length > 1 ? "s" : ""} ${listed(noClue)}`);
  const picture = huntPicture(h);
  if (!picture || !h.mapImage || !h.map?.pictureOf) problems.push("Create the map");
  else if (h.map.pictureOf !== pictureKey(picture))
    problems.push("Create the map again: it changed since the last one");
  if (h.endDate.getTime() < Date.now()) problems.push("Pick an end date in the future");
  return problems;
}

/**
 * Why a change to a live hunt is refused, or null when it is fine. Fans have pieces already, so
 * only the words that help them and a later end may change; for anything else, duplicate it.
 */
export function liveChangeProblem(
  before: Pick<
    SaveHuntInput,
    | "title"
    | "coverImage"
    | "mapImage"
    | "order"
    | "map"
    | "spots"
    | "startDate"
    | "endDate"
    | "reward"
  >,
  after: SaveHuntInput,
): string | null {
  const look = (s: HuntSpotInput, i: number) => {
    const l = pinLookInputSchema.parse(s.look ?? before.spots[i]?.look ?? {});
    return [l.shape ?? DEFAULT_SHAPE, l.fill, l.color ?? null, l.imageFit ?? null, l.autoBadge];
  };
  const shape = (h: typeof before) => {
    const picture = huntPicture(h);
    return JSON.stringify([
      picture && pictureKey(picture),
      h.coverImage ?? null,
      h.mapImage ?? null,
      h.order,
      h.startDate.getTime(),
      h.reward ? [h.reward.assetId, h.reward.limit] : null,
      h.spots.map((s, i) => [s.id, s.title, s.image ?? null, look(s, i)]),
    ]);
  };
  if (shape(before) !== shape(after))
    return "This hunt is live, so only its clues, description and end date can change. Duplicate it to change anything else.";
  if (after.spots.some((s) => !s.clue?.trim())) return "Every spot of a live hunt needs a clue";
  if (after.endDate < before.endDate)
    return "A live hunt can only end later. Use End hunt to stop it now.";
  return null;
}

// ── Progress ────────────────────────────────────────────────────────────

export type ProgressStop = {
  position: number;
  required: boolean;
  /** The fan has collected this spot. */
  done: boolean;
};

export type HuntProgress = {
  done: number;
  total: number;
  /** The first spot not collected yet, or null when every one is. */
  next: number | null;
  /** Every spot is collected: the puzzle is whole and the reward can be claimed. */
  complete: boolean;
};

/** A fan's progress. Never stored: it is read from their collects, so it can't drift. */
export function huntProgress(stops: ProgressStop[]): HuntProgress {
  const sorted = [...stops].sort((a, b) => a.position - b.position);
  const done = sorted.filter((s) => s.done).length;
  return {
    done,
    total: sorted.length,
    next: sorted.find((s) => !s.done)?.position ?? null,
    complete: sorted.length > 0 && done === sorted.length,
  };
}

/** Why a spot can't be collected yet (an earlier one is missing), or null when it can. */
export function orderLockReason(
  stops: ProgressStop[],
  position: number,
  order: string,
): string | null {
  if (order !== "ORDERED") return null;
  const missing = stops
    .filter((s) => !s.done && s.position < position)
    .sort((a, b) => a.position - b.position)[0];
  return missing ? `Collect spot ${missing.position} first` : null;
}
