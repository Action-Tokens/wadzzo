// Treasure hunts on the server (docs/hunts): saving a whole hunt in one go, the review steps, and
// its finishing reward. Spots are ordinary public pins made for the hunt, so collecting is
// untouched; the reward is a drop of its own whose only point is hidden from every map, so a
// finished run collects it like any pin and the wallet claim is the pin claim.

import { randomUUID } from "node:crypto";

import { ItemPrivacy, Prisma, type Db } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import {
  estimateMinutes,
  huntBounds,
  pathMetres,
  type HuntSection,
} from "@wadzzo/geo/hunt-geometry";
import { MINUTES_PER_SPOT } from "@wadzzo/geo/hunt-paper";
import {
  huntPath,
  liveChangeProblem,
  MAX_HUNTS_PER_BRAND,
  readHuntMap,
  submitProblems,
  type HuntStatus,
  type SaveHuntInput,
} from "@wadzzo/schemas/hunt";
import { columnsToLook, pinLookInputSchema } from "@wadzzo/schemas/pin-look";
import { createOptimizedImage, isOwnS3Url } from "@wadzzo/storage";

import { newPinData } from "./pin-create";
import { lookColumnsFor, lookData, PIN_LOOK_SELECT } from "./pin-look";

/** A drop with no stock limit: a hunt's spots never run out. */
const NO_LIMIT = 999_999;
/** Several writes in a row: more than Prisma's 5 s default allows on a far-away or busy database. */
const LONG_WRITE = { timeout: 20_000, maxWait: 10_000 };

/** What every view of a hunt reads: details, spots in order, the map and the reward. */
const HUNT_SELECT = {
  id: true,
  creatorId: true,
  platformId: true,
  title: true,
  description: true,
  coverImage: true,
  order: true,
  path: true,
  distanceMetres: true,
  estMinutes: true,
  huntMap: true,
  mapImage: true,
  maxPlayers: true,
  startDate: true,
  endDate: true,
  status: true,
  reviewNote: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  creator: { select: { id: true, name: true, profileUrl: true } },
  rewardGroup: {
    select: {
      id: true,
      limit: true,
      remaining: true,
      asset: { select: { id: true, name: true, code: true, thumbnail: true } },
    },
  },
  stops: {
    orderBy: { position: "asc" },
    select: {
      position: true,
      clue: true,
      locationGroup: {
        select: {
          id: true,
          title: true,
          image: true,
          latitude: true,
          longitude: true,
          huntOwnerId: true,
          ...PIN_LOOK_SELECT,
        },
      },
    },
  },
  _count: { select: { runs: true } },
} satisfies Prisma.HuntSelect;

type Row = Prisma.HuntGetPayload<{ select: typeof HUNT_SELECT }>;

/** The path as stored (one [lng, lat] line per spot); anything unreadable reads as none. */
export function readPath(raw: unknown): HuntSection[] {
  if (!Array.isArray(raw)) return [];
  const ok = raw.every(
    (s) =>
      Array.isArray(s) &&
      s.every((p) => Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number"),
  );
  return ok ? (raw as HuntSection[]) : [];
}

/** A hunt as the portal sees it. */
function toHunt({ _count, huntMap, stops, rewardGroup, ...t }: Row) {
  return {
    ...t,
    status: t.status as HuntStatus,
    order: t.order === "ANY" ? ("ANY" as const) : ("ORDERED" as const),
    path: readPath(t.path),
    /** null: an old trail, or a hunt whose map was never started. */
    map: readHuntMap(huntMap),
    runs: _count.runs,
    spots: stops.map(({ position, clue, locationGroup: pin }) => ({
      position,
      clue,
      // null: not made by this hunt (an old trail used the brand's own pins). Saving makes it a
      // spot of its own and leaves that pin alone.
      id: pin.huntOwnerId === t.id ? pin.id : null,
      title: pin.title,
      image: pin.image,
      look: pinLookInputSchema.parse(columnsToLook(pin)),
      lat: pin.latitude,
      lng: pin.longitude,
    })),
    reward: rewardGroup?.asset
      ? { asset: rewardGroup.asset, limit: rewardGroup.limit, remaining: rewardGroup.remaining }
      : null,
  };
}
export type HuntView = ReturnType<typeof toHunt>;

/** A saved hunt as the map maker sends it, to compare with what it sends or to copy. */
export function asInput(h: HuntView): SaveHuntInput {
  return {
    title: h.title,
    description: h.description,
    coverImage: h.coverImage,
    order: h.order,
    startDate: h.startDate,
    endDate: h.endDate,
    spots: h.spots.map(({ id, title, image, clue, look, lat, lng }) => ({
      id: id ?? undefined,
      title,
      image,
      clue,
      look,
      lat,
      lng,
    })),
    map: h.map ?? { v: 1, start: null, bends: [], drawings: [], pictureOf: null },
    mapImage: h.mapImage,
    reward: h.reward ? { assetId: h.reward.asset.id, limit: h.reward.limit } : null,
    maxPlayers: h.maxPlayers,
  };
}

/** Hunts fans may see now: live, in their dates, with a paper map (old trails have none). */
export function fanVisible(now = new Date()): Prisma.HuntWhereInput {
  return {
    hidden: false,
    mapImage: { not: null },
    startDate: { lte: now },
    endDate: { gte: now },
    status: "LIVE",
  };
}

/**
 * Why these pins can't be changed or deleted on their own, or null. A hunt's spots are changed in
 * its map maker: a spot moved or removed elsewhere would leave fans with a wrong map, or a puzzle
 * nobody can finish.
 */
export async function huntSpotProblem(
  db: Pick<Db, "locationGroup">,
  groupIds: string[],
): Promise<string | null> {
  const pin = await db.locationGroup.findFirst({
    where: {
      id: { in: groupIds },
      huntOwner: { status: { not: "ENDED" }, huntMap: { not: Prisma.AnyNull } },
    },
    select: { title: true, huntOwner: { select: { title: true } } },
  });
  return pin?.huntOwner
    ? `“${pin.title}” is a spot of the hunt “${pin.huntOwner.title}”. Change it in Drops › Hunts.`
    : null;
}

export async function assertNotHuntSpots(db: Pick<Db, "locationGroup">, groupIds: string[]) {
  const message = await huntSpotProblem(db, groupIds);
  if (message) throw new AppError(ErrorCodes.VALIDATION_FAILED, { message });
}

/**
 * Spots this hunt made that aren't among `keep` any more: deleted, or hidden once a fan has
 * collected one (their pieces stay).
 */
async function releaseSpots(tx: Prisma.TransactionClient, huntId: string, keep: string[]) {
  const gone = { huntOwnerId: huntId, id: { notIn: keep } };
  await tx.locationGroup.updateMany({
    where: { ...gone, locations: { some: { consumers: { some: {} } } } },
    data: { hidden: true },
  });
  await tx.locationGroup.deleteMany({
    where: { ...gone, locations: { every: { consumers: { none: {} } } } },
  });
}

const invalid = (message: string) => new AppError(ErrorCodes.VALIDATION_FAILED, { message });

export function hunts(db: Db) {
  async function find(id: string) {
    const row = await db.hunt.findUnique({ where: { id }, select: HUNT_SELECT });
    if (!row) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Hunt not found" });
    return row;
  }
  const get = async (id: string) => toHunt(await find(id));

  /**
   * Creates or updates the hunt's reward drop. Its single point sits on the last spot and is
   * hidden, so it never shows on a map; it is collected only by `claimReward`.
   */
  async function syncReward(
    tx: Prisma.TransactionClient,
    hunt: {
      id: string;
      creatorId: string;
      platformId: string;
      title: string;
      coverImage: string | null;
      startDate: Date;
      endDate: Date;
      rewardGroupId: string | null;
    },
    reward: SaveHuntInput["reward"],
    at: { latitude: number; longitude: number } | null,
  ) {
    if (!reward) {
      // Removing the reward ends it for new finishers; claims already made stay.
      if (hunt.rewardGroupId)
        await tx.locationGroup.update({
          where: { id: hunt.rewardGroupId },
          data: { hidden: true },
        });
      return null;
    }
    const asset = await tx.asset.findUnique({
      where: { id: reward.assetId },
      select: { id: true, creatorId: true, limit: true },
    });
    if (asset?.creatorId !== hunt.creatorId)
      throw new AppError(ErrorCodes.VALIDATION_FAILED, {
        message: "The reward must be one of the brand's own assets",
      });
    // More finishers than copies would leave the last ones with nothing to claim.
    if (asset.limit != null && reward.limit > asset.limit)
      throw new AppError(ErrorCodes.VALIDATION_FAILED, {
        message: `This item has only ${asset.limit} copies: let at most ${asset.limit} fans claim it.`,
      });

    const place = at ?? { latitude: 0, longitude: 0 };
    const common = {
      title: `${hunt.title} · finishing reward`,
      description: `For finishing the ${hunt.title} hunt`,
      image: hunt.coverImage,
      startDate: hunt.startDate,
      endDate: hunt.endDate,
      latitude: place.latitude,
      longitude: place.longitude,
      assetId: asset.id,
      hidden: false,
    };

    if (hunt.rewardGroupId) {
      const current = await tx.locationGroup.findUnique({
        where: { id: hunt.rewardGroupId },
        select: {
          limit: true,
          remaining: true,
          assetId: true,
          locations: { select: { id: true } },
        },
      });
      if (current) {
        const claimed = current.limit - current.remaining;
        if (current.assetId !== asset.id && claimed > 0)
          throw new AppError(ErrorCodes.VALIDATION_FAILED, {
            message: "Fans have already claimed this reward, so its asset can't change",
          });
        await tx.locationGroup.update({
          where: { id: hunt.rewardGroupId },
          data: {
            ...common,
            limit: reward.limit,
            remaining: Math.max(0, reward.limit - claimed),
            approved: null,
          },
        });
        await tx.location.updateMany({
          where: { locationGroupId: hunt.rewardGroupId },
          data: { latitude: place.latitude, longitude: place.longitude, hidden: true },
        });
        return hunt.rewardGroupId;
      }
    }

    const group = await tx.locationGroup.create({
      data: {
        ...common,
        creatorId: hunt.creatorId,
        platformId: hunt.platformId,
        privacy: ItemPrivacy.PUBLIC,
        radius: 0,
        limit: reward.limit,
        remaining: reward.limit,
        multiPin: false,
        approved: null,
        locations: {
          create: [
            {
              latitude: place.latitude,
              longitude: place.longitude,
              hidden: true,
              autoCollect: false,
            },
          ],
        },
      },
      select: { id: true },
    });
    return group.id;
  }

  /** A live hunt: only its clues, description and a later end may change. */
  async function saveLive(before: HuntView, input: SaveHuntInput, rewardGroupId?: string) {
    const problem = liveChangeProblem(asInput(before), input);
    if (problem) throw invalid(problem);
    const { endDate } = input;
    const clues = input.spots.flatMap((s, i) => {
      const clue = s.clue!.trim();
      return clue === before.spots[i]!.clue ? [] : [{ id: s.id!, position: i + 1, clue }];
    });
    await db.$transaction(async (tx) => {
      await tx.hunt.update({
        where: { id: before.id },
        data: {
          description: input.description ?? null,
          endDate,
          maxPlayers: input.maxPlayers ?? null,
        },
      });
      await tx.locationGroup.updateMany({ where: { huntOwnerId: before.id }, data: { endDate } });
      if (rewardGroupId)
        await tx.locationGroup.update({ where: { id: rewardGroupId }, data: { endDate } });
      for (const { id, position, clue } of clues) {
        await tx.huntStop.updateMany({ where: { huntId: before.id, position }, data: { clue } });
        await tx.locationGroup.update({ where: { id }, data: { description: clue } });
      }
    }, LONG_WRITE);
    return get(before.id);
  }

  /** Saves the whole hunt (details, spots, map, reward) in one transaction. */
  async function save(
    who: { creatorId: string; platformId: string },
    input: SaveHuntInput,
  ): Promise<HuntView> {
    const row = input.id ? await find(input.id) : null;
    const before = row && toHunt(row);
    if (before) {
      if (before.creatorId !== who.creatorId)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Hunt not found" });
      if (before.status === "ENDED") throw invalid("An ended hunt can't change. Duplicate it.");
      if (input.updatedAt && before.updatedAt.getTime() > input.updatedAt.getTime() + 1)
        throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
          message: "Someone else saved this hunt meanwhile. Reload it to see their changes.",
        });
      // Fans already playing keep their place: the limit can't go below them.
      if (input.maxPlayers != null && input.maxPlayers < before.runs)
        throw invalid(`${before.runs} fans are already playing: let at least ${before.runs} play.`);
      if (before.status === "LIVE") return saveLive(before, input, row.rewardGroup?.id);
    } else {
      const count = await db.hunt.count({ where: { creatorId: who.creatorId, hidden: false } });
      if (count >= MAX_HUNTS_PER_BRAND)
        throw invalid(`A brand can keep up to ${MAX_HUNTS_PER_BRAND} hunts`);
    }
    if (input.mapImage && input.mapImage !== before?.mapImage && !isOwnS3Url(input.mapImage))
      throw invalid("Create the map here first: this picture isn't one of ours");

    const mine = new Map(before?.spots.flatMap((s) => (s.id ? [[s.id, s] as const] : [])));
    if (input.spots.some((s) => s.id && !mine.has(s.id)))
      throw invalid("One of these spots isn't in this hunt any more. Reload it.");

    // Each spot's pin columns, worked out before the transaction (they may read its image).
    const spots = await Promise.all(
      input.spots.map(async (s) => {
        const clue = s.clue?.trim() ? s.clue.trim() : null;
        const was = s.id ? mine.get(s.id) : undefined;
        if (was) {
          const image = s.image ?? null;
          const optimizedImage =
            image === was.image
              ? undefined
              : image && (await createOptimizedImage(image).catch(() => null));
          const look = await lookColumnsFor(db, who.creatorId, s.look);
          const data = {
            title: s.title,
            description: clue ?? "",
            image,
            ...(optimizedImage !== undefined && { optimizedImage }),
            latitude: s.lat,
            longitude: s.lng,
            ...(look && lookData(look)),
            startDate: input.startDate,
            endDate: input.endDate,
          };
          return { id: was.id!, clue, lat: s.lat, lng: s.lng, update: data };
        }
        const data = await newPinData(db, {
          creatorId: who.creatorId,
          platformId: who.platformId,
          lat: s.lat,
          lng: s.lng,
          radius: 0,
          pinNumber: 1,
          title: s.title,
          description: clue ?? "",
          image: s.image ?? undefined,
          look: s.look,
          startDate: input.startDate,
          endDate: input.endDate,
          // The fan sees the piece in AR: it never collects itself.
          autoCollect: false,
          pinCollectionLimit: NO_LIMIT,
          multiPin: false,
        });
        return { id: randomUUID(), clue, lat: s.lat, lng: s.lng, create: data };
      }),
    );

    const path = huntPath(input);
    const metres = pathMetres(path);
    const end = spots[spots.length - 1];
    const data = {
      title: input.title,
      description: input.description ?? null,
      coverImage: input.coverImage ?? null,
      order: input.order,
      path: path as Prisma.InputJsonValue,
      distanceMetres: metres,
      estMinutes: path.length
        ? // On foot: hunts are walked.
          estimateMinutes(metres) + input.spots.length * MINUTES_PER_SPOT
        : 0,
      ...(huntBounds(input.spots, path) ?? { minLat: 0, maxLat: 0, minLng: 0, maxLng: 0 }),
      startDate: input.startDate,
      endDate: input.endDate,
      // A hunt changed while it is in review comes back, so nobody approves what they didn't see.
      status: "DRAFT",
      huntMap: input.map as Prisma.InputJsonValue,
      mapImage: input.mapImage ?? null,
      maxPlayers: input.maxPlayers ?? null,
      rewardMinStops: null,
      layerId: null,
    };

    const id = await db.$transaction(async (tx) => {
      const hunt = before
        ? await tx.hunt.update({ where: { id: before.id }, data, select: { id: true } })
        : await tx.hunt.create({
            data: { ...data, creatorId: who.creatorId, platformId: who.platformId },
            select: { id: true },
          });
      // New spots in two batched writes, however many there are.
      const made = spots.flatMap((s) => (s.create ? [{ id: s.id, ...s.create }] : []));
      if (made.length) {
        await tx.locationGroup.createMany({
          data: made.map(({ locations: _points, ...pin }) => ({
            ...pin,
            platformId: who.platformId,
            huntOwnerId: hunt.id,
          })),
        });
        await tx.location.createMany({
          data: made.flatMap(({ id, locations }) =>
            locations.createMany.data.map((p) => ({ ...p, locationGroupId: id })),
          ),
        });
      }
      for (const s of spots) {
        if (!s.update) continue;
        await tx.locationGroup.update({ where: { id: s.id }, data: s.update });
        await tx.location.updateMany({
          where: { locationGroupId: s.id },
          data: { latitude: s.lat, longitude: s.lng },
        });
      }
      await tx.huntStop.deleteMany({ where: { huntId: hunt.id } });
      await releaseSpots(
        tx,
        hunt.id,
        spots.map((s) => s.id),
      );
      await tx.huntStop.createMany({
        data: spots.map((s, i) => ({
          huntId: hunt.id,
          locationGroupId: s.id,
          position: i + 1,
          clue: s.clue,
        })),
      });
      const rewardGroupId = await syncReward(
        tx,
        {
          id: hunt.id,
          creatorId: who.creatorId,
          platformId: who.platformId,
          title: input.title,
          coverImage: input.coverImage ?? null,
          startDate: input.startDate,
          endDate: input.endDate,
          rewardGroupId: row?.rewardGroup?.id ?? null,
        },
        input.reward,
        end ? { latitude: end.lat, longitude: end.lng } : null,
      );
      await tx.hunt.update({ where: { id: hunt.id }, data: { rewardGroupId } });
      return hunt.id;
    }, LONG_WRITE);
    return get(id);
  }

  /** Live: its spots show on the map (from its start date) and its reward can be claimed. */
  async function goLive(h: Awaited<ReturnType<typeof find>>) {
    await db.$transaction([
      db.hunt.update({
        where: { id: h.id },
        data: { status: "LIVE", reviewNote: null, publishedAt: h.publishedAt ?? new Date() },
      }),
      ...(h.rewardGroup
        ? [db.locationGroup.update({ where: { id: h.rewardGroup.id }, data: { approved: true } })]
        : []),
    ]);
    return get(h.id);
  }

  return {
    find,
    get,
    save,

    async list(where: Prisma.HuntWhereInput, brands = 1) {
      const rows = await db.hunt.findMany({
        where: { hidden: false, ...where },
        select: HUNT_SELECT,
        orderBy: { updatedAt: "desc" },
        take: MAX_HUNTS_PER_BRAND * brands,
      });
      return rows.map(toHunt);
    },

    /**
     * Publishes a draft once nothing is missing: it goes live straight away, with no review
     * (fans see it from its start date). A hunt still in review from before is approved here.
     */
    async submit(id: string) {
      const h = await get(id);
      if (h.status !== "DRAFT") throw invalid("Only a draft can be published");
      const problems = submitProblems(h);
      if (problems.length) throw invalid(problems.join(". "));
      return goLive(await find(id));
    },

    /** An admin's yes for a hunt still in review (sent before publishing needed no review). */
    async approve(id: string) {
      const h = await find(id);
      if (h.status !== "PENDING") throw invalid("This hunt isn't in review");
      if (h.endDate < new Date()) throw invalid("Its end date has passed: send it back");
      return goLive(h);
    },

    /** Back to the brand as a draft, with a note saying what to fix. */
    async reject(id: string, note: string) {
      const h = await find(id);
      if (h.status !== "PENDING") throw invalid("This hunt isn't in review");
      await db.hunt.update({ where: { id }, data: { status: "DRAFT", reviewNote: note } });
      return get(id);
    },

    /**
     * Ends a hunt: its spots leave the map, and fans keep the pieces they have. Pins an old trail
     * borrowed from the brand stay as they are.
     */
    async end(id: string) {
      const h = await get(id);
      const row = await find(id);
      await db.$transaction([
        db.hunt.update({
          where: { id },
          // Routes saved in old trails came from Mapbox, which may not be kept.
          data: { status: "ENDED", ...(h.map ? {} : { path: [] }) },
        }),
        ...(h.map
          ? [db.locationGroup.updateMany({ where: { huntOwnerId: id }, data: { hidden: true } })]
          : []),
        ...(row.rewardGroup
          ? [db.locationGroup.update({ where: { id: row.rewardGroup.id }, data: { hidden: true } })]
          : []),
      ]);
      return get(id);
    },

    /** A copy to change freely: a draft with its own spots, and the same map until it changes. */
    async duplicate(id: string) {
      const h = await get(id);
      const copy = asInput(h);
      // One that has ended runs again from now, for as long as it did.
      if (h.endDate < new Date()) {
        copy.startDate = new Date();
        copy.endDate = new Date(Date.now() + (h.endDate.getTime() - h.startDate.getTime()));
      }
      return save(h, { ...copy, spots: copy.spots.map((s) => ({ ...s, id: undefined })) });
    },

    /** Deletes a hunt nobody has started, with its spots. */
    async remove(id: string) {
      const h = await find(id);
      if (h._count.runs > 0) throw invalid("Fans have started this hunt: end it instead");
      await db.$transaction(async (tx) => {
        await tx.huntStop.deleteMany({ where: { huntId: id } });
        await releaseSpots(tx, id, []);
        await tx.hunt.delete({ where: { id } });
        if (h.rewardGroup)
          await tx.locationGroup.update({
            where: { id: h.rewardGroup.id },
            data: { hidden: true },
          });
      }, LONG_WRITE);
      return { id };
    },

    /** Started, finished, and how many hunters collected each spot (where people drop off). */
    async stats(id: string) {
      const h = await find(id);
      const [started, finished, ...collected] = await Promise.all([
        db.huntRun.count({ where: { huntId: id } }),
        db.huntRun.count({ where: { huntId: id, completedAt: { not: null } } }),
        ...h.stops.map((s) =>
          db.huntRun.count({
            where: {
              huntId: id,
              user: {
                LocationConsumer: {
                  some: { location: { locationGroupId: s.locationGroup.id } },
                },
              },
            },
          }),
        ),
      ]);
      return {
        started,
        finished,
        rewardsClaimed: h.rewardGroup ? h.rewardGroup.limit - h.rewardGroup.remaining : 0,
        spots: h.stops.map((s, i) => ({
          position: s.position,
          title: s.locationGroup.title,
          collected: collected[i]!,
        })),
      };
    },
  };
}
