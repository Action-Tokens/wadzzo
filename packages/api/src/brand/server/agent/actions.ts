/**
 * Carries out a change the map agent proposed, once the person confirmed it.
 *
 * Nothing the agent wrote is trusted here: every action is re-checked against
 * the brand it acts for (ids must be the brand's own), the person's card edits
 * are validated, and the same input rules as the normal forms apply.
 */
import { PinType, type Prisma } from "@wadzzo/db";
import { z } from "zod";

import { circleAround } from "@wadzzo/geo/map-geometry";
import { jobQueue } from "../../lib/jobs";
import { hotspots } from "../hotspots";
import { asInput, assertNotHuntSpots, hunts } from "../hunts";
import { lookColumnsFor, lookData } from "../pin-look";
import {
  UNLIMITED_COLLECTIONS,
  type ActionEdits,
  type HuntChanges,
  type HuntDraft,
  type PinDefaults,
  type ProposedAction,
} from "@wadzzo/agent-contract";
import { AnnouncementInput, EventInput, announcementData, eventData } from "../../routers/events";
import type { Db } from "@wadzzo/db";
import { createOptimizedImage } from "@wadzzo/storage";
import { BADWORDS } from "@wadzzo/schemas/banned-word";
import { collectGameInput } from "@wadzzo/schemas/collect-game";
import { isBuiltinShape, pinLookInputSchema } from "@wadzzo/schemas/pin-look";
import { MIN_HUNT_SPOTS, plainHuntMap, saveHuntSchema, submitProblems } from "@wadzzo/schemas/hunt";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { checkLayer } from "../../../shared/layers";
import type { TrpcContext } from "../../../context";
import { entry } from "../../assistant/catalogue";
import { cardFields, isBare, VALUE_KEY, withEdits } from "../../assistant/fields";
import {
  checkInput,
  engineSession,
  inputShape,
  mayUseEngine,
  runCatalogue,
} from "../../assistant/run";

export type ActingBrand = { creatorId: string; platformId: string };
export type ActionResult = {
  message: string;
  pinJobId?: string;
  /** Made for several brands: every brand's pin job. */
  pinJobIds?: string[];
  id?: string;
};

const DAY = 86_400_000;
const bad = (text: string) =>
  BADWORDS.some((w) => text.toLowerCase().includes(w.toLowerCase())) ? text : null;
const badRequest = (message: string) => new AppError(ErrorCodes.VALIDATION_FAILED, { message });
const day = z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), "Not a date");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// ─── Card edits ──────────────────────────────────────────────────────────────

/**
 * How a proposal says its pins should look. The shape is checked against the brand's own
 * shapes when it is applied (see `lookColumnsFor`); the rest follows the pin form's rules.
 */
const LookChoiceInput = pinLookInputSchema
  .pick({ fill: true, color: true, autoBadge: true, imageFit: true })
  .extend({ shape: z.string().min(1).max(64) });

const PinDefaultsInput = z.object({
  type: z.enum(PinType),
  startDate: day,
  endDate: day,
  autoCollect: z.boolean(),
  collectGame: collectGameInput,
  pinNumber: z.number().int().min(1).max(200),
  radius: z.number().min(0).max(5000),
  collectionLimit: z.number().int().min(1).max(UNLIMITED_COLLECTIONS),
  grouping: z.enum(["per-location", "single-group"]),
  look: LookChoiceInput.optional(),
});

export const ActionEditsInput = z.object({
  keep: z.array(z.string()).max(200).optional(),
  // The game is checked with the rest when the pins are made.
  defaults: PinDefaultsInput.partial()
    .extend({ collectGame: z.string().nullable().optional() })
    .optional(),
  draft: z.record(z.string(), z.unknown()).optional(),
  input: z.record(z.string(), z.unknown()).optional(),
}) satisfies z.ZodType<ActionEdits>;

// ─── Entry point ─────────────────────────────────────────────────────────────

export async function executeAction(
  db: Db,
  brand: ActingBrand,
  action: ProposedAction,
  edits: ActionEdits = {},
  /** The map layer the brand is in (docs/layers): new pins and hotspots go in it. */
  layerId: string | null = null,
  /** The confirming person's request, for `run_action` (portal functions run as them). */
  trpc?: TrpcContext,
): Promise<ActionResult> {
  switch (action.type) {
    case "create_pins":
      return createPins(
        db,
        brand,
        action.items,
        { ...action.defaults, ...edits.defaults },
        edits.keep,
        layerId,
      );
    case "update_pins":
      return updatePins(
        db,
        brand,
        action.pins.map((p) => p.id),
        action.changes,
      );
    case "hide_pins": {
      await assertNotHuntSpots(
        db,
        action.pins.map((p) => p.id),
      );
      const { count } = await db.locationGroup.updateMany({
        where: {
          id: { in: action.pins.map((p) => p.id) },
          creatorId: brand.creatorId,
        },
        data: { hidden: true },
      });
      return { message: `Deleted ${plural(count, "pin")}.` };
    }
    case "hotspot_state":
      return hotspotState(db, brand, action.hotspot.id, action.op);
    case "update_hotspot": {
      await ownHotspot(db, brand, action.hotspot.id);
      const c = action.changes;
      const look = await lookColumnsFor(db, brand.creatorId, c.look);
      await hotspots(db).update(brand.creatorId, action.hotspot.id, {
        ...(look && { look }),
        hotspotStartDate: c.startDate && new Date(c.startDate).toISOString(),
        hotspotEndDate: c.endDate && new Date(c.endDate).toISOString(),
        dropEveryDays: c.dropEveryDays,
        pinDurationDays: c.pinDurationDays,
        autoCollect: c.autoCollect,
        collectGame: parse(collectGameInput, c.collectGame),
        scope: "future_drops",
      });
      return { message: `Updated hotspot “${action.hotspot.title}”.` };
    }
    case "create_hotspot":
      return createHotspot(db, brand, { ...action.hotspot, ...(edits.draft as object) }, layerId);
    case "create_hunt":
      return createHunt(db, brand, action.hunt, edits.draft ?? {});
    case "update_hunt":
      return updateHunt(db, brand, action.hunt.id, action.changes, edits.draft ?? {});
    case "create_event":
      return createEvent(db, brand, {
        ...action.event,
        ...(edits.draft as object),
      });
    case "update_event":
      return updateEvent(db, brand, action.event.id, action.changes);
    case "delete_event": {
      const { count } = await db.creatorEvent.deleteMany({
        where: { id: action.event.id, creatorId: brand.creatorId },
      });
      if (!count)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "That event no longer exists",
        });
      return { message: `Deleted event “${action.event.title}”.` };
    }
    case "create_announcement":
      return createAnnouncement(db, brand, {
        ...action.announcement,
        ...(edits.draft as object),
      });
    case "update_announcement":
      return updateAnnouncement(db, brand, action.announcement.id, action.changes);
    case "delete_announcement": {
      const { count } = await db.creatorAnnouncement.deleteMany({
        where: { id: action.announcement.id, creatorId: brand.creatorId },
      });
      if (!count)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "That announcement no longer exists",
        });
      return {
        message: `Deleted announcement “${action.announcement.title}”.`,
      };
    }
    case "run_action":
      return runAction(db, brand, action.action.id, action.input, edits.input, trpc);
    case "create_trail":
    case "update_trail":
      // A proposal from an older chat: trails were replaced by hunts (docs/hunts).
      throw badRequest("Trails are now hunts. Make one under Drops › Hunts.");
  }
}

/** What can be made once for each of several brands; anything else belongs to one brand. */
const ONE_PER_BRAND: ProposedAction["type"][] = [
  "create_pins",
  "create_hotspot",
  "create_event",
  "create_announcement",
];

/**
 * Carries out a confirmed proposal for several brands (an admin with more than one picked): one
 * copy each, in no layer. A problem with the first one stops before anything is made; a later one
 * is reported, and the rest still go ahead.
 */
export async function executeForBrands(
  db: Db,
  brands: (ActingBrand & { name: string })[],
  action: ProposedAction,
  edits: ActionEdits = {},
): Promise<ActionResult & { made: ActingBrand[] }> {
  if (!ONE_PER_BRAND.includes(action.type))
    throw badRequest("This is for one brand only. Choose just that brand, then ask again.");
  const look =
    action.type === "create_pins"
      ? { ...action.defaults, ...edits.defaults }.look
      : action.type === "create_hotspot"
        ? ({ ...action.hotspot, ...edits.draft } as typeof action.hotspot).look
        : undefined;
  if (look?.shape && !isBuiltinShape(look.shape))
    throw badRequest("That pin shape belongs to one brand. Choose a built-in shape.");

  const made: ActingBrand[] = [];
  const failed: string[] = [];
  const pinJobIds: string[] = [];
  let message = "";
  for (const brand of brands) {
    try {
      const result = await executeAction(db, brand, action, edits);
      made.push(brand);
      message ||= result.message;
      if (result.pinJobId) pinJobIds.push(result.pinJobId);
    } catch (err) {
      if (made.length === 0) throw err;
      console.error("[agent.confirm] one of several brands", err);
      failed.push(brand.name);
    }
  }
  return {
    message: failed.length
      ? `${message} Made for ${made.length} of ${brands.length} brands; it didn't work for ${failed.join(", ")}.`
      : `${message} One copy for each of ${brands.length} brands.`,
    ...(pinJobIds.length && { pinJobId: pinJobIds[0], pinJobIds }),
    made,
  };
}

// ─── Pins ────────────────────────────────────────────────────────────────────

async function createPins(
  db: Db,
  brand: ActingBrand,
  items: Extract<ProposedAction, { type: "create_pins" }>["items"],
  rawDefaults: PinDefaults,
  keep?: string[],
  rawLayerId: string | null = null,
): Promise<ActionResult> {
  const defaults = parse(PinDefaultsInput, rawDefaults);
  const layerId = (await checkLayer(db, brand.creatorId, rawLayerId)) ?? null;
  const look = await lookColumnsFor(db, brand.creatorId, defaults.look);
  const start = new Date(defaults.startDate);
  const end = new Date(defaults.endDate);
  if (end <= start) throw badRequest("The pins must end after they start");

  const chosen = keep ? items.filter((i) => keep.includes(i.key)) : items;
  if (chosen.length === 0) throw badRequest("Pick at least one place");
  const banned = chosen.map((i) => bad(i.title)).find(Boolean);
  if (banned) throw badRequest(`“${banned}” contains a banned word. Untick it and try again.`);

  const pins = chosen.map((i) => {
    // Events keep their own dates; everything else uses the card's dates.
    const ownDates = i.kind === "event" && i.startDate && i.endDate;
    return {
      id: i.key,
      type: defaults.type,
      title: i.title.slice(0, 120),
      description: i.address ?? i.title,
      latitude: i.lat,
      longitude: i.lng,
      startDate: (ownDates ? new Date(i.startDate!) : start).toISOString(),
      endDate: (ownDates ? new Date(new Date(i.endDate!).getTime() + DAY - 1) : end).toISOString(),
      pinCollectionLimit: defaults.collectionLimit,
      radius: defaults.radius,
      url: i.url,
      image: i.image,
      gPlaceId: i.gPlaceId,
    };
  });
  const pinOptions = {
    autoCollect: defaults.autoCollect,
    groupingMode: defaults.grouping,
    pinNumber: defaults.pinNumber,
    ...(defaults.collectGame && { collectGame: defaults.collectGame }),
    // The worker puts the pins in this layer (docs/layers); left out = regular.
    ...(layerId && { layerId }),
    // Plain column values: the task server writes them as they are.
    ...(look && { look: look as Prisma.InputJsonObject }),
  };

  const job = await db.locationGroupJob.create({
    data: {
      creatorId: brand.creatorId,
      status: "pending",
      total: pins.length,
      payload: { pins, pinOptions },
      redeemMode: defaults.grouping,
    },
    select: { id: true },
  });
  // One attempt: a retry after a partial run would create duplicate pins.
  await jobQueue(db).enqueue(
    "create_pins",
    brand.creatorId,
    {
      locationGroupJobId: job.id,
      creatorId: brand.creatorId,
      pins,
      pinOptions,
    },
    1,
  );
  return {
    message: `Creating ${plural(pins.length, "pin")}…`,
    pinJobId: job.id,
  };
}

async function updatePins(
  db: Db,
  brand: ActingBrand,
  ids: string[],
  changes: Extract<ProposedAction, { type: "update_pins" }>["changes"],
): Promise<ActionResult> {
  const pins = await db.locationGroup.findMany({
    where: { id: { in: ids }, creatorId: brand.creatorId, hidden: false },
    select: {
      id: true,
      image: true,
      startDate: true,
      endDate: true,
      limit: true,
      remaining: true,
    },
  });
  if (pins.length === 0)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Those pins no longer exist" });
  await assertNotHuntSpots(db, ids);
  if (changes.title && (changes.title.trim().length < 3 || bad(changes.title)))
    throw badRequest("That title isn't allowed");
  const look = await lookColumnsFor(db, brand.creatorId, changes.look);
  const collectGame = parse(collectGameInput, changes.collectGame);
  for (const url of [changes.link, changes.image])
    if (url && !/^https?:\/\//i.test(url)) throw badRequest("Links must start with http(s)://");

  const optimizedImage = changes.image
    ? await createOptimizedImage(changes.image).catch(() => null)
    : undefined;

  await db.$transaction(async (tx) => {
    for (const p of pins) {
      const start = changes.startDate ? new Date(changes.startDate) : p.startDate;
      const end = changes.endDate
        ? new Date(new Date(changes.endDate).getTime() + DAY - 1)
        : p.endDate;
      if (end <= start) throw badRequest("A pin would end before it starts");
      const collected = p.limit - p.remaining;
      await tx.locationGroup.update({
        where: { id: p.id },
        data: {
          title: changes.title?.trim(),
          description: changes.description,
          link: changes.link,
          collectGame,
          ...(changes.image && { image: changes.image, optimizedImage }),
          startDate: changes.startDate ? start : undefined,
          endDate: changes.endDate ? end : undefined,
          ...(changes.collectionLimit && {
            limit: changes.collectionLimit,
            remaining: Math.max(0, changes.collectionLimit - collected),
          }),
          ...(look && lookData(look)),
        },
      });
    }
    if (changes.autoCollect !== undefined) {
      await tx.location.updateMany({
        where: { locationGroupId: { in: pins.map((p) => p.id) } },
        data: { autoCollect: changes.autoCollect },
      });
    }
  });
  return { message: `Updated ${plural(pins.length, "pin")}.` };
}

// ─── Hotspots ────────────────────────────────────────────────────────────────

async function ownHotspot(db: Db, brand: ActingBrand, id: string) {
  const h = await db.hotspot.findFirst({
    where: { id, creatorId: brand.creatorId, hidden: false },
    select: { id: true },
  });
  if (!h)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "That hotspot no longer exists" });
  return h;
}

async function hotspotState(
  db: Db,
  brand: ActingBrand,
  id: string,
  op: "pause" | "resume" | "delete",
): Promise<ActionResult> {
  await ownHotspot(db, brand, id);
  if (op === "pause") await hotspots(db).pause(brand.creatorId, id);
  else if (op === "resume") await hotspots(db).resume(brand.creatorId, id);
  else await hotspots(db).delete(brand.creatorId, id);
  return {
    message: {
      pause: "Hotspot paused.",
      resume: "Hotspot resumed.",
      delete: "Hotspot deleted.",
    }[op],
  };
}

const HotspotDraftInput = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().max(2000).optional(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    radiusMetres: z.number().min(50).max(50_000),
    type: z.enum(PinType),
    startDate: day,
    endDate: day,
    dropEveryDays: z.number().int().min(1).max(365),
    pinDurationDays: z.number().int().min(1).max(365),
    pinNumber: z.number().int().min(1).max(100),
    collectionLimit: z.number().int().min(1).max(UNLIMITED_COLLECTIONS),
    autoCollect: z.boolean(),
    collectGame: collectGameInput,
    look: LookChoiceInput.optional(),
  })
  .refine((h) => new Date(h.endDate) > new Date(h.startDate), {
    message: "The hotspot must end after it starts",
  })
  .refine((h) => !bad(h.title), { message: "That title isn't allowed" });

async function createHotspot(
  db: Db,
  brand: ActingBrand,
  raw: unknown,
  rawLayerId: string | null = null,
): Promise<ActionResult> {
  const h = parse(HotspotDraftInput, raw);
  const layerId = (await checkLayer(db, brand.creatorId, rawLayerId)) ?? null;
  const look = await lookColumnsFor(db, brand.creatorId, h.look);
  const { hotspotId } = await hotspots(db).create(brand.creatorId, {
    ...(look && { look }),
    title: h.title,
    description: h.description,
    type: h.type,
    dropEveryDays: h.dropEveryDays,
    pinDurationDays: h.pinDurationDays,
    hotspotStartDate: new Date(h.startDate).toISOString(),
    hotspotEndDate: new Date(h.endDate).toISOString(),
    pinNumber: h.pinNumber,
    pinCollectionLimit: h.collectionLimit,
    autoCollect: h.autoCollect,
    collectGame: h.collectGame,
    hotspotShape: "circle",
    geoJson: circleAround({ lat: h.lat, lng: h.lng }, h.radiusMetres),
    creatorId: brand.creatorId,
    layerId,
  });
  return { message: `Hotspot “${h.title}” created.`, id: hotspotId };
}

// ─── Hunts (docs/hunts): saved and published, like the hunt maker ───────

const text = (v: unknown) => (typeof v === "string" ? v : undefined);

/**
 * A hunt made in the chat. The card may change the name and clues (`draft.title`,
 * `draft.spots[i].clue`) and adds the cover and the paper map the browser drew; the places stay
 * as proposed. Sent for review when nothing is missing, else kept as a draft saying what is.
 */
async function createHunt(
  db: Db,
  brand: ActingBrand,
  hunt: HuntDraft,
  draft: Record<string, unknown>,
): Promise<ActionResult> {
  const edited = Array.isArray(draft.spots) ? (draft.spots as Record<string, unknown>[]) : [];
  const spots = hunt.spots.map((s, i) => ({
    lat: s.lat,
    lng: s.lng,
    title: text(edited[i]?.title) ?? s.title,
    clue: text(edited[i]?.clue) ?? s.clue,
  }));
  if (spots.length < MIN_HUNT_SPOTS)
    throw badRequest(`A hunt needs at least ${MIN_HUNT_SPOTS} spots`);
  const input = parse(saveHuntSchema, {
    title: text(draft.title) ?? hunt.title,
    description: text(draft.description) ?? hunt.description ?? null,
    coverImage: text(draft.coverImage) ?? null,
    order: hunt.order,
    startDate: hunt.startDate,
    endDate: hunt.endDate,
    spots,
    // Spot 1 is where fans begin: no extra start point (an older worker's `start` isn't used).
    map: plainHuntMap(
      { lat: spots[0]!.lat, lng: spots[0]!.lng },
      spots.length,
      text(draft.pictureOf) ?? null,
    ),
    mapImage: text(draft.mapImage) ?? null,
    // Picked on the card: one of the brand's store items (checked when saved), or none.
    reward: draft.reward ?? null,
    // Picked on the card; none = any number of fans.
    maxPlayers: draft.maxPlayers ?? null,
  });
  const service = hunts(db);
  const saved = await service.save(brand, input);
  const missing = submitProblems(saved);
  if (missing.length)
    return {
      message: `Hunt “${saved.title}” saved as a draft. Still to do: ${missing.join("; ")}. Finish it in the hunt maker.`,
      id: saved.id,
    };
  await service.submit(saved.id);
  return { message: `Hunt “${saved.title}” published.`, id: saved.id };
}

/**
 * A hunt's name, clues or end changed from the chat (the card may edit them, and adds the paper
 * map drawn again when the name changed). Saved with the hunt rules (a live hunt keeps its
 * limits); one still in review from before is published when nothing is missing.
 */
async function updateHunt(
  db: Db,
  brand: ActingBrand,
  id: string,
  proposed: HuntChanges,
  draft: Record<string, unknown>,
): Promise<ActionResult> {
  const service = hunts(db);
  const h = await service.get(id);
  if (h.creatorId !== brand.creatorId)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Hunt not found" });
  const changes: HuntChanges = {
    ...proposed,
    ...(text(draft.title) !== undefined && { title: text(draft.title) }),
    ...(Array.isArray(draft.clues) && { clues: draft.clues as HuntChanges["clues"] }),
    ...(text(draft.endDate) !== undefined && { endDate: text(draft.endDate) }),
  };
  const input = asInput(h);
  input.id = h.id;
  if (changes.title !== undefined) input.title = changes.title;
  if (changes.endDate !== undefined) input.endDate = new Date(changes.endDate);
  for (const c of changes.clues ?? []) {
    const spot = input.spots[c.spot - 1];
    if (!spot) throw badRequest(`This hunt has no spot ${c.spot}`);
    spot.clue = c.clue;
  }
  const mapImage = text(draft.mapImage);
  if (mapImage) {
    input.mapImage = mapImage;
    input.map = { ...input.map, pictureOf: text(draft.pictureOf) ?? null };
  }
  const wasInReview = h.status === "PENDING";
  const saved = await service.save(brand, parse(saveHuntSchema, input));
  if (!wasInReview) return { message: `Hunt “${saved.title}” changed.`, id: saved.id };
  const missing = submitProblems(saved);
  if (missing.length)
    return {
      message: `Hunt “${saved.title}” changed; it is a draft again. Still to do: ${missing.join("; ")}.`,
      id: saved.id,
    };
  await service.submit(saved.id);
  return { message: `Hunt “${saved.title}” changed and published.`, id: saved.id };
}

// ─── Events & announcements (same rules as the Events pages) ─────────────────

const toEventInput = (e: Record<string, unknown>) =>
  parse(EventInput, {
    title: e.title,
    description: e.description,
    coverImage: e.coverImage ?? null,
    startDate: e.startDate ? new Date(e.startDate as string) : undefined,
    endDate: e.endDate ? new Date(e.endDate as string) : undefined,
    venueName: e.venueName ?? null,
    address: e.address ?? null,
    latitude: e.lat ?? e.latitude ?? null,
    longitude: e.lng ?? e.longitude ?? null,
    link: e.link ?? null,
    linkLabel: e.linkLabel ?? null,
    capacity: e.capacity ?? null,
    pinIds: [],
    bountyIds: [],
  });

async function createEvent(
  db: Db,
  brand: ActingBrand,
  draft: Record<string, unknown>,
): Promise<ActionResult> {
  const input = toEventInput(draft);
  const row = await db.creatorEvent.create({
    data: {
      ...eventData(input),
      creatorId: brand.creatorId,
      platformId: brand.platformId,
    },
    select: { id: true },
  });
  return { message: `Event “${input.title}” created.`, id: row.id };
}

async function updateEvent(
  db: Db,
  brand: ActingBrand,
  id: string,
  changes: Record<string, unknown>,
): Promise<ActionResult> {
  const current = await db.creatorEvent.findFirst({
    where: { id, creatorId: brand.creatorId },
  });
  if (!current)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "That event no longer exists" });
  const input = toEventInput({ ...current, ...changes });
  // Linked pins and bounties are left as they are.
  await db.creatorEvent.update({ where: { id }, data: eventData(input) });
  return { message: `Updated event “${input.title}”.`, id };
}

const toAnnouncementInput = (a: Record<string, unknown>) =>
  parse(AnnouncementInput, {
    title: a.title,
    body: a.body,
    images: a.images ?? [],
    pinned: a.pinned ?? false,
    ctaLabel: a.ctaLabel ?? null,
    ctaUrl: a.ctaUrl ?? null,
    expiresAt: a.expiresAt ? new Date(a.expiresAt as string) : null,
  });

async function createAnnouncement(
  db: Db,
  brand: ActingBrand,
  draft: Record<string, unknown>,
): Promise<ActionResult> {
  const input = toAnnouncementInput(draft);
  const row = await db.creatorAnnouncement.create({
    data: {
      ...announcementData(input),
      creatorId: brand.creatorId,
      platformId: brand.platformId,
    },
    select: { id: true },
  });
  return { message: `Announcement “${input.title}” posted.`, id: row.id };
}

async function updateAnnouncement(
  db: Db,
  brand: ActingBrand,
  id: string,
  changes: Record<string, unknown>,
): Promise<ActionResult> {
  const current = await db.creatorAnnouncement.findFirst({
    where: { id, creatorId: brand.creatorId },
  });
  if (!current)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
      message: "That announcement no longer exists",
    });
  const input = toAnnouncementInput({ ...current, ...changes });
  await db.creatorAnnouncement.update({
    where: { id },
    data: announcementData(input),
  });
  return { message: `Updated announcement “${input.title}”.`, id };
}

/** Validates with a form schema, turning its first problem into a readable error. */
function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw badRequest(
      issue ? `${issue.path.join(".") || "Input"}: ${issue.message}` : "Invalid input",
    );
  }
  return r.data as z.infer<T>;
}

/** Wallet changes an admin may make for a brand, the platform paying (docs/assistant). */
const PLATFORM_PAID: Record<
  string,
  (ctx: TrpcContext, input: unknown, by: { actorId: string }) => Promise<{ assetId: number }>
> = {
  // Loaded when used: it brings in the wallet's server code.
  "fan.item.create": async (ctx, input, by) => {
    const { createItemForBrand } = await import("../stellar/item-for-brand");
    return createItemForBrand(ctx as Parameters<typeof createItemForBrand>[0], input, by);
  },
};

/**
 * A brand portal change the assistant proposed (docs/assistant), confirmed in the chat: checked
 * again (still a listed change, confirmed by the brand or an admin of its platform), then run as
 * the brand with the portal's own checks.
 */
async function runAction(
  db: Db,
  brand: ActingBrand,
  id: string,
  proposed: unknown,
  edited: Record<string, unknown> | undefined,
  trpc: TrpcContext | undefined,
): Promise<ActionResult> {
  const e = entry(id);
  if (e?.kind !== "change") throw badRequest("This action isn't available any more.");
  const userId = trpc?.session?.user.id;
  // The brand's own wallet change: only its browser runs it, where its wallet signs
  // (agent.finishInBrowser). An admin's for the brand: made here, the platform paying.
  const paid = e.wallet ? PLATFORM_PAID[e.id] : undefined;
  if (e.wallet && (!userId || userId === brand.creatorId || !paid))
    throw badRequest("This one needs your wallet: press Create on the card to sign it.");
  const who = { userId: userId ?? "", creatorId: brand.creatorId };
  if (!trpc || !userId || !(await mayUseEngine(db, who)))
    throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
      message: "Only the brand, or an admin of its platform, can confirm this.",
    });
  // Always as the brand, also when an admin confirms for it: the functions act on their session.
  const session =
    userId === brand.creatorId
      ? trpc.session
      : await engineSession(db, who, trpc.session?.user.walletType);
  if (!session) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Brand not found" });
  const asBrand = { ...trpc, session } as TrpcContext;
  // Only the boxes the card shows may change: never which thing it is, or whose.
  const shape = await inputShape(e.id);
  const editable = new Set(
    cardFields(shape, e.value, e.skip)
      .filter((f) => f.kind !== "summary")
      .map((f) => f.key),
  );
  const edits = Object.entries(edited ?? {}).filter(([k]) => editable.has(k));
  // One bare value (which post, a picture's address): the card's box, or what was proposed.
  const input = isBare(shape)
    ? edits.length
      ? edited![VALUE_KEY]
      : proposed
    : withEdits(shape, proposed, Object.fromEntries(edits));
  const problem = await checkInput(e.id, input);
  if (problem) throw badRequest(problem);
  if (paid) {
    const made = await paid(asBrand, input, { actorId: userId });
    const title = e.title.replace(/ \(your wallet signs it\)$/, "");
    return { message: `Done: ${title} (the platform paid)`, id: String(made.assetId) };
  }
  await runCatalogue(asBrand, e.id, input, { allowChange: true });
  return { message: `Done: ${e.title}` };
}
