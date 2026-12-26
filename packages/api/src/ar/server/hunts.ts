// Treasure hunts for fans (docs/hunts): progress, the order lock and runs. Progress is never
// stored, it is read from the fan's collects, so it can't drift; a run only records when the
// fan started, finished and claimed the reward.

import type { Db, Prisma } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { orderLockReason, huntProgress, type ProgressStop } from "@wadzzo/schemas/hunt";

import { fanVisible } from "../../brand/server/hunts";

/**
 * Pins on a hunt that isn't approved yet stay off the fan apps (docs/hunts): a pin that is a
 * spot of a draft or in-review hunt is hidden, unless it is also a spot of a hunt fans can
 * already see (old trails could share pins). Spread into a LocationGroup filter; it sets only `OR`.
 */
export function huntApprovalGate(now = new Date()) {
  return {
    OR: [
      {
        huntStops: {
          none: {
            hunt: {
              hidden: false,
              OR: [{ status: "DRAFT" }, { status: "PENDING", publishedAt: null }],
            },
          },
        },
      },
      { huntStops: { some: { hunt: fanVisible(now) } } },
    ],
  } satisfies Prisma.LocationGroupWhereInput;
}

/**
 * What every public list of pins leaves out (docs/hunts): deleted pins, pins that haven't started,
 * pins with no point on the map (a hunt's reward) and the spots of hunts that aren't approved.
 * Sets `OR`, `hidden`, `startDate` and `locations`.
 */
export function onPublicMaps(now = new Date()) {
  return {
    hidden: false,
    startDate: { lte: now },
    locations: { some: { hidden: false } },
    ...huntApprovalGate(now),
  } satisfies Prisma.LocationGroupWhereInput;
}

/** Whether a pin is held back because its only hunts aren't approved yet. */
export async function hiddenByHunt(db: Db, groupId: string) {
  const shown = await db.locationGroup.findFirst({
    where: { id: groupId, ...huntApprovalGate() },
    select: { id: true },
  });
  return !shown;
}

type HuntForProgress = {
  id: string;
  order: string;
  stops: { position: number; required: boolean; locationGroupId: string }[];
};

/** Which of `groupIds` the user has collected (any point of the drop). */
async function collectedGroups(db: Db, userId: string, groupIds: string[]) {
  if (!groupIds.length) return new Set<string>();
  const rows = await db.locationConsumer.findMany({
    where: { userId, location: { locationGroupId: { in: groupIds } } },
    select: { location: { select: { locationGroupId: true } } },
  });
  return new Set(rows.map((r) => r.location.locationGroupId).filter((id): id is string => !!id));
}

/** Each stop with whether the user collected it. */
export async function progressStops(
  db: Db,
  userId: string | null,
  hunt: HuntForProgress,
): Promise<(ProgressStop & { locationGroupId: string })[]> {
  const done = userId
    ? await collectedGroups(
        db,
        userId,
        hunt.stops.map((s) => s.locationGroupId),
      )
    : new Set<string>();
  return hunt.stops.map((s) => ({
    position: s.position,
    required: s.required,
    locationGroupId: s.locationGroupId,
    done: done.has(s.locationGroupId),
  }));
}

const STOPS_FOR_PROGRESS = {
  id: true,
  title: true,
  order: true,
  maxPlayers: true,
  stops: {
    orderBy: { position: "asc" as const },
    select: { position: true, required: true, locationGroupId: true },
  },
};

/** The fan-visible hunts a drop is a stop on. */
function huntsWithStop(db: Db, groupId: string) {
  return db.hunt.findMany({
    where: { ...fanVisible(), stops: { some: { locationGroupId: groupId } } },
    select: STOPS_FOR_PROGRESS,
  });
}

/**
 * Throws when a fan who isn't playing yet can't join: the hunt already has `maxPlayers` fans
 * (null = no limit). Fans already playing always carry on.
 */
export async function assertHuntRoom(
  db: Db,
  userId: string,
  hunt: { id: string; maxPlayers: number | null },
) {
  if (hunt.maxPlayers == null) return;
  const mine = await db.huntRun.findUnique({
    where: { userId_huntId: { userId, huntId: hunt.id } },
    select: { id: true },
  });
  if (mine) return;
  if ((await db.huntRun.count({ where: { huntId: hunt.id } })) >= hunt.maxPlayers)
    throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
      message: "This hunt is full: no more fans can join it.",
    });
}

/**
 * Throws when a hunt's spot can't be collected now: the hunt is full (for a fan not playing
 * yet), or it needs an earlier spot first. Runs inside `assertClaimable`, so AR capture,
 * auto-collect and QR (web and mobile) all obey it.
 */
export async function assertHuntCollectable(db: Db, userId: string, groupId: string) {
  const list = await huntsWithStop(db, groupId);
  for (const t of list) {
    await assertHuntRoom(db, userId, t);
    if (t.order !== "ORDERED") continue;
    const stops = await progressStops(db, userId, t);
    const position = stops.find((s) => s.locationGroupId === groupId)?.position;
    if (position == null) continue;
    const reason = orderLockReason(stops, position, t.order);
    if (reason) {
      const missing = stops.find((s) => !s.done && s.position < position);
      const name = missing
        ? await db.locationGroup
            .findUnique({ where: { id: missing.locationGroupId }, select: { title: true } })
            .then((g) => g?.title)
        : null;
      throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
        message: `${reason}${name ? ` (${name})` : ""} in “${t.title}”`,
      });
    }
  }
}

/**
 * After a collect: start the fan's run on every hunt the drop is a stop on (collecting a spot
 * joins its hunt), and mark it finished once every spot is in. Best effort: never fails
 * the collect.
 */
export async function recordHuntCollect(
  db: Db,
  userId: string,
  groupId: string,
  platformId: string,
) {
  try {
    const list = await huntsWithStop(db, groupId);
    for (const t of list) {
      const stops = await progressStops(db, userId, t);
      const p = huntProgress(stops);
      const run = await db.huntRun.upsert({
        where: { userId_huntId: { userId, huntId: t.id } },
        create: { userId, huntId: t.id, platformId },
        update: {},
        select: { id: true, completedAt: true },
      });
      if (p.complete && !run.completedAt)
        await db.huntRun.update({ where: { id: run.id }, data: { completedAt: new Date() } });
    }
  } catch (err) {
    console.error("[hunts] recording a collect failed", err);
  }
}
