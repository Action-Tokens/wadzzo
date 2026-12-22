import { Prisma, type PrismaClient } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The daily event finder with the event search stubbed and an in-memory database.
vi.mock("./logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("./db", () => ({ db: {} }));
const findPlacedEvents = vi.fn();
vi.mock("../agent/web", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../agent/web")>()),
  findPlacedEvents,
}));

const { runWatch, runDueWatches, fingerprint } = await import("./event-finder");

const NOW = new Date("2026-12-10T12:00:00Z"); // 06:00 in Clinton, IA
const CENTER = { lat: 41.844, lng: -90.189 };

type Row = Record<string, any>;

/** What the tests read back from the stand-in's tables (the rest stays loose). */
type Stored = { id: string };
type WatchRow = Stored & { nextRunAt: Date };
type PinRow = Stored & {
  title: string;
  description: string;
  locations: { create: { autoCollect: boolean }[] };
};

/*
 * The stand-in below takes Prisma's arguments and keeps loose rows on purpose: it only has to act
 * like the few queries the finder makes. Its own body is exempt from the any-safety checks; what
 * it hands back to the tests is typed (Stored, WatchRow, PinRow).
 */
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call */

/** Just enough of Prisma for the finder: the filters it uses, and the unique key on records. */
function fakeDb(watch: Row, existingPins: Row[] = []) {
  const watches: Row[] = [watch];
  const records: Row[] = [];
  const events: Row[] = [];
  const pins: Row[] = [...existingPins];
  const range = (v: any, r: any) =>
    r === undefined ||
    (typeof r !== "object" || r instanceof Date
      ? v === r
      : (r.gte === undefined || v >= r.gte) && (r.lte === undefined || v <= r.lte));
  let n = 0;
  const db: Row = {
    eventWatch: {
      findUnique: async ({ where }: Row) => watches.find((w) => w.id === where.id) ?? null,
      findMany: async ({ where }: Row) =>
        watches.filter((w) => w.active === where.active && w.nextRunAt <= where.nextRunAt.lte),
      update: async ({ where, data }: Row) =>
        Object.assign(
          watches.find((w) => w.id === where.id)!,
          data,
        ),
    },
    foundEvent: {
      findMany: async ({ where }: Row) =>
        records.filter(
          (r) =>
            r.creatorId === where.creatorId &&
            range(r.startDate, where.startDate) &&
            range(r.latitude, where.latitude) &&
            range(r.longitude, where.longitude),
        ),
      create: async ({ data }: Row) => {
        if (
          records.some((r) => r.creatorId === data.creatorId && r.fingerprint === data.fingerprint)
        )
          throw new Prisma.PrismaClientKnownRequestError("duplicate", {
            code: "P2002",
            clientVersion: "test",
          });
        const row = { id: `rec_${++n}`, ...data };
        records.push(row);
        return row;
      },
      update: async ({ where, data }: Row) =>
        Object.assign(
          records.find((r) => r.id === where.id)!,
          data,
        ),
    },
    creatorEvent: {
      create: async ({ data }: Row) => {
        const row = { id: `ev_${++n}`, ...data };
        events.push(row);
        return row;
      },
    },
    locationGroup: {
      findFirst: async ({ where }: Row) =>
        pins.find(
          (p) =>
            p.creatorId === where.creatorId &&
            !p.hidden &&
            range(p.endDate, where.endDate) &&
            p.locations.create.some(
              (l: Row) =>
                range(l.latitude, where.locations.some.latitude) &&
                range(l.longitude, where.locations.some.longitude),
            ),
        ) ?? null,
      create: async ({ data }: Row) => {
        const row = { id: `pin_${++n}`, hidden: false, ...data };
        pins.push(row);
        return row;
      },
    },
  };
  db.$transaction = async (work: (tx: Row) => Promise<unknown>) => work(db);
  return {
    db: db as unknown as PrismaClient,
    watches: watches as WatchRow[],
    records,
    events: events as Stored[],
    pins: pins as PinRow[],
  };
}
/* eslint-enable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call */

const watch = (over: Row = {}): Row => ({
  id: "w1",
  platformId: "clintoncounty",
  creatorId: "brand_1",
  createdById: "admin_1",
  areaName: "Clinton, IA",
  latitude: CENTER.lat,
  longitude: CENTER.lng,
  radiusKm: 20,
  interests: [],
  maxPinsPerRun: 10,
  timeZone: "America/Chicago",
  runHour: 6,
  collectionLimit: 999_999,
  autoCollect: false,
  layerId: null,
  active: true,
  nextRunAt: new Date("2026-12-10T12:00:00Z"),
  ...over,
});

let seq = 0;
const event = (over: Row = {}): Row => ({
  title: `Event ${++seq}`,
  description: "Fun for everyone.",
  startDate: "2026-12-13",
  endDate: "2026-12-13",
  venueName: "Wild Rose Casino",
  displayAddress: "Wild Rose Casino, 777 Wild Rose Dr, Clinton, IA",
  lat: CENTER.lat + 0.01,
  lng: CENTER.lng,
  url: "https://clinton.example/event",
  ...over,
});

const found = (events: Row[]) =>
  findPlacedEvents.mockResolvedValue({ found: events.length, upcoming: events.length, events });

beforeEach(() => {
  findPlacedEvents.mockReset();
  seq = 0;
});

describe("the daily event finder", () => {
  it("drops a live event pin exactly at the venue, with the brand's event entry", async () => {
    const f = fakeDb(watch());
    found([event({ title: "Holiday Market" })]);
    const summary = await runWatch(f.db, "w1", { now: NOW, jobId: "job_1" });

    expect(summary).toMatchObject({ pinned: 1, duplicates: 0, outside: 0 });
    expect(findPlacedEvents).toHaveBeenCalledWith(
      "events, festivals, markets, concerts, fairs and family activities",
      "Clinton, IA",
      25,
      { creatorId: "brand_1", platformId: "clintoncounty", jobId: "job_1" },
      45,
    );
    const [pin] = f.pins;
    expect(pin).toMatchObject({
      creatorId: "brand_1",
      platformId: "clintoncounty",
      title: "Holiday Market",
      type: "EVENT",
      approved: true,
      startDate: NOW,
      endDate: new Date("2026-12-14T05:59:59.999Z"), // end of Dec 13 in Clinton
      limit: 999_999,
      remaining: 999_999,
      radius: 75,
      link: "https://clinton.example/event",
      events: { connect: { id: f.events[0]!.id } },
      locations: {
        create: [{ latitude: CENTER.lat + 0.01, longitude: CENTER.lng, autoCollect: false }],
      },
    });
    expect(pin!.description).toContain("Sun, Dec 13 · Wild Rose Casino, 777 Wild Rose Dr");
    expect(f.events[0]).toMatchObject({
      title: "Holiday Market",
      venueName: "Wild Rose Casino",
      startDate: new Date("2026-12-13T06:00:00Z"),
      endDate: new Date("2026-12-14T05:59:59.999Z"),
    });
    expect(f.records[0]).toMatchObject({
      locationGroupId: pin!.id,
      creatorEventId: f.events[0]!.id,
    });
    // The next run is 06:00 tomorrow in Clinton.
    expect(f.watches[0]!.nextRunAt).toEqual(new Date("2026-12-11T12:00:00Z"));
  });

  it("searches for the watch's interests when it has some", async () => {
    const f = fakeDb(watch({ interests: ["live music", "food"] }));
    found([]);
    await runWatch(f.db, "w1", { now: NOW });
    expect(findPlacedEvents.mock.calls[0]![0]).toBe("live music, food");
  });

  it("never pins the same event twice, even when its title is written differently", async () => {
    const f = fakeDb(watch());
    found([event({ title: "Holiday Market" })]);
    await runWatch(f.db, "w1", { now: NOW });

    found([event({ title: "The 2026 Holiday Market", lat: CENTER.lat + 0.0105 })]);
    const again = await runWatch(f.db, "w1", { now: new Date("2026-12-11T12:00:00Z") });
    expect(again).toMatchObject({ pinned: 0, duplicates: 1 });
    expect(f.pins).toHaveLength(1);
  });

  it("still remembers an event after its pin was deleted", async () => {
    const f = fakeDb(watch());
    found([event({ title: "Holiday Market" })]);
    await runWatch(f.db, "w1", { now: NOW });
    f.pins.length = 0; // the brand deleted the pin

    const again = await runWatch(f.db, "w1", { now: new Date("2026-12-11T12:00:00Z") });
    expect(again).toMatchObject({ pinned: 0, duplicates: 1 });
  });

  it("pins each date of a recurring event", async () => {
    const f = fakeDb(watch());
    found([
      event({ title: "Farmers Market", startDate: "2026-12-12", endDate: "2026-12-12" }),
      event({ title: "Farmers Market", startDate: "2026-12-19", endDate: "2026-12-19" }),
    ]);
    expect(await runWatch(f.db, "w1", { now: NOW })).toMatchObject({ pinned: 2 });
  });

  it("skips a spot where the brand already has a pin for the event's day", async () => {
    const f = fakeDb(watch(), [
      {
        id: "mine",
        creatorId: "brand_1",
        hidden: false,
        endDate: new Date("2026-12-14T03:00:00Z"),
        locations: { create: [{ latitude: CENTER.lat + 0.01003, longitude: CENTER.lng }] },
      },
    ]);
    found([event({ title: "Holiday Market" })]);
    expect(await runWatch(f.db, "w1", { now: NOW })).toMatchObject({ pinned: 0, duplicates: 1 });
  });

  it("skips events outside the area", async () => {
    const f = fakeDb(watch({ radiusKm: 5 }));
    found([event({ lat: CENTER.lat + 0.3 })]); // ~33 km away
    expect(await runWatch(f.db, "w1", { now: NOW })).toMatchObject({ pinned: 0, outside: 1 });
  });

  it("pins at most maxPinsPerRun, soonest first, and leaves the rest for the next run", async () => {
    const f = fakeDb(watch({ maxPinsPerRun: 2 }));
    const list = [
      event({
        title: "Late",
        startDate: "2026-12-20",
        endDate: "2026-12-20",
        lat: CENTER.lat + 0.02,
      }),
      event({
        title: "Soon",
        startDate: "2026-12-11",
        endDate: "2026-12-11",
        lat: CENTER.lat + 0.03,
      }),
      event({
        title: "Middle",
        startDate: "2026-12-15",
        endDate: "2026-12-15",
        lat: CENTER.lat + 0.04,
      }),
    ];
    found(list);
    const first = await runWatch(f.db, "w1", { now: NOW });
    expect(first).toMatchObject({ pinned: 2, overLimit: 1 });
    expect(f.pins.map((p) => p.title)).toEqual(["Soon", "Middle"]);

    found(list);
    const next = await runWatch(f.db, "w1", { now: new Date("2026-12-11T12:00:00Z") });
    expect(next).toMatchObject({ pinned: 1, duplicates: 2 });
    expect(f.pins.map((p) => p.title)).toEqual(["Soon", "Middle", "Late"]);
  });

  it("uses the watch's collection settings and layer", async () => {
    const f = fakeDb(watch({ collectionLimit: 50, autoCollect: true, layerId: "layer_events" }));
    found([event()]);
    await runWatch(f.db, "w1", { now: NOW });
    expect(f.pins[0]).toMatchObject({ limit: 50, remaining: 50, layerId: "layer_events" });
    expect(f.pins[0]!.locations.create[0]!.autoCollect).toBe(true);
  });

  it("tries again in an hour when the search fails", async () => {
    const f = fakeDb(watch());
    findPlacedEvents.mockRejectedValue(new Error("Gemini is down"));
    const summary = await runWatch(f.db, "w1", { now: NOW });
    expect(summary).toMatchObject({ pinned: 0, error: "Gemini is down" });
    expect(f.watches[0]!.nextRunAt).toEqual(new Date("2026-12-10T13:00:00Z"));
  });

  it("leaves paused watches alone, unless run by hand, which keeps the daily time", async () => {
    const f = fakeDb(watch({ active: false }));
    found([event()]);
    expect(await runWatch(f.db, "w1", { now: NOW })).toEqual({ skipped: "watch paused" });
    expect(await runWatch(f.db, "w1", { now: NOW, force: true })).toMatchObject({ pinned: 1 });
    expect(f.watches[0]!.nextRunAt).toEqual(new Date("2026-12-10T12:00:00Z"));
  });

  it("runs only the watches that are due", async () => {
    const f = fakeDb(watch({ nextRunAt: new Date("2026-12-11T12:00:00Z") }));
    found([event()]);
    expect(await runDueWatches(f.db, NOW)).toMatchObject({ checked: 0, pinned: 0 });
    expect(await runDueWatches(f.db, new Date("2026-12-11T12:05:00Z"))).toMatchObject({
      checked: 1,
      pinned: 1,
    });
  });

  it("keys an event by its simplified title, day and ~100 m spot", () => {
    expect(
      fingerprint({
        title: "The 2026 Holiday Market!",
        startDate: "2026-12-13",
        lat: 41.85412,
        lng: -90.18901,
      }),
    ).toBe("holiday market|2026-12-13|41.854,-90.189");
  });
});
