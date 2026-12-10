/**
 * src/lib/event-finder.ts
 *
 * The daily event finder (docs/event-finder/README.md). An admin sets up a watch (model
 * EventWatch): a brand, an area and what to look for. Every day, at `runHour` in the area's time
 * zone, the worker:
 *
 *  1. asks Gemini (with Google Search) for upcoming events in the area, and places each exactly
 *     with Google Maps (agent/web.ts: findPlacedEvents);
 *  2. skips events outside the area, events it already pinned for the brand (FoundEvent, kept
 *     even after the pin is deleted), and spots where the brand already has a pin that day;
 *  3. for each new event (at most `maxPinsPerRun`), creates the brand's event entry and a live
 *     event pin at the venue, shown from now until the end of the event's last day.
 *
 * Nothing is kept in memory: a restart, or a worker that was down, catches up on its next look.
 */

import { Prisma, type EventWatch, type PrismaClient } from "@prisma/client";

import { eventTitleKey, findPlacedEvents, sameEvent, type PlacedEvent } from "../agent/web";
import { metresBetween } from "../agent/area";
import { logger } from "./logger";
import { endOfDay, localDay, nextAtHour, startOfDay } from "./zoned";

/** Only events starting within this many days get a pin now; later ones are found nearer the time. */
export const LOOKAHEAD_DAYS = 45;
/** Events asked for per run (one Gemini search). */
const SEARCH_LIMIT = 25;
/** Fans collect within 75 m (the app's capture radius); the pin sits exactly on the venue. */
export const COLLECT_RADIUS_M = 75;
/** Another record of the brand's this close, on the same day with a similar title, is the same event. */
const SAME_EVENT_M = 300;
/** A pin of the brand's this close, ending on the event's days, already covers it. */
const ALREADY_PINNED_M = 75;
/** A failed run (Gemini or Google down) is tried again this soon. */
const RETRY_MS = 60 * 60_000;
const ALL_EVENTS = "events, festivals, markets, concerts, fairs and family activities";

export type RunSummary = {
  at: string;
  found: number;
  upcoming: number;
  placed: number;
  outside: number;
  duplicates: number;
  overLimit: number;
  pinned: number;
  pins: { title: string; startDate: string; endDate: string; venue?: string }[];
  error?: string;
};

type Watch = EventWatch;

/** The key that makes one event one row per brand: simplified title, start day, ~100 m spot. */
export function fingerprint(e: { title: string; startDate: string; lat: number; lng: number }) {
  return `${eventTitleKey(e.title)}|${e.startDate}|${e.lat.toFixed(3)},${e.lng.toFixed(3)}`;
}

const DAY_MS = 86_400_000;
const degBox = (lat: number, metres: number) => {
  const dLat = metres / 111_320;
  const dLng = metres / (111_320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  return { dLat, dLng };
};

/** Already pinned for this brand: an earlier record of the same event, or a pin covering it. */
async function alreadyCovered(
  prisma: PrismaClient,
  watch: Watch,
  e: PlacedEvent,
  key: string,
): Promise<boolean> {
  const start = new Date(`${e.startDate}T00:00:00Z`);
  const near = degBox(e.lat, SAME_EVENT_M);
  const records = await prisma.foundEvent.findMany({
    where: {
      creatorId: watch.creatorId,
      startDate: {
        gte: new Date(start.getTime() - DAY_MS),
        lte: new Date(start.getTime() + 2 * DAY_MS),
      },
      latitude: { gte: e.lat - near.dLat, lte: e.lat + near.dLat },
      longitude: { gte: e.lng - near.dLng, lte: e.lng + near.dLng },
    },
    select: {
      fingerprint: true,
      title: true,
      startDate: true,
      gPlaceId: true,
      latitude: true,
      longitude: true,
    },
  });
  const same = records.some(
    (r) =>
      r.fingerprint === key ||
      (sameEvent(
        { title: r.title, startDate: localDay(r.startDate, watch.timeZone) },
        { title: e.title, startDate: e.startDate },
      ) &&
        ((e.gPlaceId && r.gPlaceId === e.gPlaceId) ||
          metresBetween(r.latitude, r.longitude, e.lat, e.lng) <= SAME_EVENT_M)),
  );
  if (same) return true;

  // A pin the brand already has here (made by hand, or by the map agent) for the event's days.
  const pin = degBox(e.lat, ALREADY_PINNED_M);
  const covering = await prisma.locationGroup.findFirst({
    where: {
      creatorId: watch.creatorId,
      hidden: false,
      endDate: {
        gte: startOfDay(e.startDate, watch.timeZone),
        lte: endOfDay(e.endDate, watch.timeZone),
      },
      locations: {
        some: {
          latitude: { gte: e.lat - pin.dLat, lte: e.lat + pin.dLat },
          longitude: { gte: e.lng - pin.dLng, lte: e.lng + pin.dLng },
        },
      },
    },
    select: { id: true },
  });
  return Boolean(covering);
}

/** The pin's text: the event's description, then its dates and venue. */
function describe(e: PlacedEvent): string {
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const d = (day: string) => when.format(new Date(`${day}T12:00:00Z`));
  const dates = e.startDate === e.endDate ? d(e.startDate) : `${d(e.startDate)} – ${d(e.endDate)}`;
  return [e.description, `${dates}${e.displayAddress ? ` · ${e.displayAddress}` : ""}`]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The event entry and its live pin, plus the record that stops it being pinned again. One
 * transaction: if the record already exists (another run got there first) nothing is made.
 */
async function pinEvent(
  prisma: PrismaClient,
  watch: Watch,
  e: PlacedEvent,
  key: string,
  now: Date,
) {
  const endsAt = endOfDay(e.endDate, watch.timeZone);
  const startsAt = startOfDay(e.startDate, watch.timeZone);
  const description = describe(e);
  try {
    return await prisma.$transaction(async (tx) => {
      const record = await tx.foundEvent.create({
        data: {
          watchId: watch.id,
          creatorId: watch.creatorId,
          platformId: watch.platformId,
          fingerprint: key,
          title: e.title,
          startDate: startsAt,
          endDate: endsAt,
          venueName: e.venueName ?? null,
          address: e.displayAddress || null,
          latitude: e.lat,
          longitude: e.lng,
          gPlaceId: e.gPlaceId ?? null,
          url: e.url ?? null,
        },
      });
      const event = await tx.creatorEvent.create({
        data: {
          creatorId: watch.creatorId,
          platformId: watch.platformId,
          title: e.title,
          description: e.description ?? "",
          startDate: startsAt,
          endDate: endsAt,
          venueName: e.venueName ?? null,
          address: e.displayAddress || null,
          latitude: e.lat,
          longitude: e.lng,
          link: e.url ?? null,
          linkLabel: e.url ? "Event page" : null,
        },
      });
      const pin = await tx.locationGroup.create({
        data: {
          creatorId: watch.creatorId,
          platformId: watch.platformId,
          title: e.title,
          description,
          type: "EVENT",
          // Shown from when it's found until the end of the event's last day.
          startDate: now,
          endDate: endsAt,
          limit: watch.collectionLimit,
          remaining: watch.collectionLimit,
          latitude: e.lat,
          longitude: e.lng,
          radius: COLLECT_RADIUS_M,
          link: e.url ?? null,
          multiPin: false,
          // No review: the admin chose live pins for the finder.
          approved: true,
          layerId: watch.layerId,
          events: { connect: { id: event.id } },
          // Exactly at the venue: never scattered.
          locations: {
            create: [{ latitude: e.lat, longitude: e.lng, autoCollect: watch.autoCollect }],
          },
        },
      });
      await tx.foundEvent.update({
        where: { id: record.id },
        data: { locationGroupId: pin.id, creatorEventId: event.id },
      });
      return pin.id;
    });
  } catch (error) {
    // Another run recorded this event first.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      return null;
    throw error;
  }
}

/** One run of a watch: search, filter, pin. Records the summary and the next run time. */
export async function runWatch(
  prisma: PrismaClient,
  watchId: string,
  opts: { now?: Date; jobId?: string; force?: boolean } = {},
): Promise<RunSummary | { skipped: string }> {
  const now = opts.now ?? new Date();
  const watch = await prisma.eventWatch.findUnique({ where: { id: watchId } });
  if (!watch) return { skipped: "watch not found" };
  if (!watch.active && !opts.force) return { skipped: "watch paused" };

  const summary: RunSummary = {
    at: now.toISOString(),
    found: 0,
    upcoming: 0,
    placed: 0,
    outside: 0,
    duplicates: 0,
    overLimit: 0,
    pinned: 0,
    pins: [],
  };

  try {
    const query = watch.interests.length ? watch.interests.join(", ") : ALL_EVENTS;
    const result = await findPlacedEvents(
      query,
      watch.areaName,
      SEARCH_LIMIT,
      { creatorId: watch.creatorId, platformId: watch.platformId, jobId: opts.jobId },
      LOOKAHEAD_DAYS,
    );
    summary.found = result.found;
    summary.upcoming = result.upcoming;
    summary.placed = result.events.length;

    // Soonest first, so the daily limit keeps the events that matter now.
    const events = [...result.events].sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (const e of events) {
      if (metresBetween(watch.latitude, watch.longitude, e.lat, e.lng) > watch.radiusKm * 1000) {
        summary.outside++;
        continue;
      }
      const key = fingerprint(e);
      if (await alreadyCovered(prisma, watch, e, key)) {
        summary.duplicates++;
        continue;
      }
      // Over the limit: not recorded, so a later run can still pin it.
      if (summary.pinned >= watch.maxPinsPerRun) {
        summary.overLimit++;
        continue;
      }
      const pinId = await pinEvent(prisma, watch, e, key, now);
      if (!pinId) {
        summary.duplicates++;
        continue;
      }
      summary.pinned++;
      summary.pins.push({
        title: e.title,
        startDate: e.startDate,
        endDate: e.endDate,
        venue: e.venueName ?? e.displayAddress,
      });
    }
  } catch (error) {
    summary.error = error instanceof Error ? error.message : String(error);
    logger.error(`[event-finder] watch ${watch.id} failed: ${summary.error}`);
  }

  await prisma.eventWatch.update({
    where: { id: watch.id },
    data: {
      lastRunAt: now,
      lastRunSummary: summary as unknown as Prisma.InputJsonValue,
      // A "Run now" doesn't move the daily run; a failed search tries again in an hour.
      ...(opts.force
        ? {}
        : {
            nextRunAt: summary.error
              ? new Date(now.getTime() + RETRY_MS)
              : nextAtHour(now, watch.timeZone, watch.runHour),
          }),
    },
  });
  logger.info(
    `[event-finder] ${watch.areaName} (${watch.id}): found ${summary.found}, pinned ${summary.pinned}, duplicates ${summary.duplicates}, outside ${summary.outside}`,
  );
  return summary;
}

/** Every active watch whose run is due. One failing doesn't stop the others. */
export async function runDueWatches(prisma: PrismaClient, now = new Date(), jobId?: string) {
  const due = await prisma.eventWatch.findMany({
    where: { active: true, nextRunAt: { lte: now } },
    select: { id: true },
    orderBy: { nextRunAt: "asc" },
  });
  const out = { checked: due.length, pinned: 0, failed: 0, errors: [] as string[] };
  for (const { id } of due) {
    const result = await runWatch(prisma, id, { now, jobId });
    if ("pinned" in result) {
      out.pinned += result.pinned;
      if (result.error) {
        out.failed++;
        out.errors.push(`${id}: ${result.error}`);
      }
    }
  }
  return out;
}
