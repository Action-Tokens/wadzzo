import { beforeAll, describe, expect, it, vi } from "vitest";

// Admin › Event finder (routers/admin/event-finder.ts): who may see and change watches, run
// against a stand-in database.
vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));
const enqueueJob = vi.fn(async () => ({ id: "job_1" }));
vi.mock("@wadzzo/jobs", () => ({ enqueueJob, getJob: vi.fn() }));

const WADZZO = { id: "wadzzo", name: "Wadzzo", isRoot: true };
const CLINTON = { id: "clintoncounty", name: "Clinton County", isRoot: false };

const watches = [
  { id: "w_wadzzo", platformId: "wadzzo", creatorId: "brand_w", areaName: "Austin, TX" },
  { id: "w_clinton", platformId: "clintoncounty", creatorId: "brand_c", areaName: "Clinton, IA" },
];
const brands = [
  { id: "brand_w", platformId: "wadzzo", approved: true },
  { id: "brand_c", platformId: "clintoncounty", approved: true },
];

function ctxFor(site: typeof WADZZO, adminOf: typeof WADZZO | null) {
  const db = {
    admin: {
      findUnique: vi.fn(async () =>
        adminOf ? { platformId: adminOf.id, platform: { isRoot: adminOf.isRoot } } : null,
      ),
    },
    creator: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          brands.find((b) => b.id === where.id) ?? null,
      ),
    },
    eventWatch: {
      findMany: vi.fn(async ({ where }: { where: { platformId?: string } }) =>
        watches
          .filter((w) => !where.platformId || w.platformId === where.platformId)
          .map((w) => ({ ...w, _count: { found: 0 } })),
      ),
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          watches.find((w) => w.id === where.id) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: object }) => ({ id: "w_new", ...data })),
      update: vi.fn(async ({ data }: { data: object }) => data),
      delete: vi.fn(),
    },
    auditLog: { create: vi.fn() },
  };
  return { session: { user: { id: "GCALLER" } }, platform: site, db };
}

type Caller = ReturnType<
  typeof import("../routers/admin/event-finder").eventFinderRouter.createCaller
>;
let caller: (ctx: ReturnType<typeof ctxFor>) => Caller;

beforeAll(async () => {
  const { createCallerFactory } = await import("../trpc");
  const { eventFinderRouter } = await import("../routers/admin/event-finder");
  const make = createCallerFactory(eventFinderRouter);
  caller = (ctx) => make(ctx as never) as Caller;
});

const newWatch = (creatorId: string) => ({
  creatorId,
  areaName: "Clinton, IA",
  latitude: 41.84,
  longitude: -90.19,
  radiusKm: 20,
  timeZone: "America/Chicago",
});

describe("the event finder admin", () => {
  it("is admins only", async () => {
    await expect(caller(ctxFor(CLINTON, null)).list()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows a partner admin only their own platform's watches", async () => {
    const list = await caller(ctxFor(CLINTON, CLINTON)).list();
    expect(list.map((w) => w.id)).toEqual(["w_clinton"]);
  });

  it("shows a Wadzzo admin every platform's watches", async () => {
    const list = await caller(ctxFor(WADZZO, WADZZO)).list();
    expect(list.map((w) => w.id)).toEqual(["w_wadzzo", "w_clinton"]);
  });

  it("doesn't let a partner admin touch another platform's watch or brand", async () => {
    const clinton = caller(ctxFor(CLINTON, CLINTON));
    await expect(clinton.runNow({ id: "w_wadzzo" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(clinton.remove({ id: "w_wadzzo" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(clinton.save(newWatch("brand_w"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it("saves a watch on the brand's platform with the agreed pin defaults", async () => {
    const ctx = ctxFor(CLINTON, CLINTON);
    await caller(ctx).save({ ...newWatch("brand_c"), interests: ["Music", "music", "Food"] });
    expect(ctx.db.eventWatch.create).toHaveBeenCalledTimes(1);
    expect(ctx.db.eventWatch.create.mock.calls[0]![0].data).toMatchObject({
      creatorId: "brand_c",
      platformId: "clintoncounty",
      createdById: "GCALLER",
      interests: ["music", "food"],
      collectionLimit: 999_999,
      autoCollect: false,
      maxPinsPerRun: 10,
      runHour: 6,
      active: true,
    });
  });

  it("refuses a time zone it doesn't know", async () => {
    await expect(
      caller(ctxFor(CLINTON, CLINTON)).save({ ...newWatch("brand_c"), timeZone: "Mars/Olympus" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("runs a watch now as a worker job for its brand", async () => {
    expect(await caller(ctxFor(CLINTON, CLINTON)).runNow({ id: "w_clinton" })).toEqual({
      jobId: "job_1",
    });
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      type: "event_finder",
      creatorId: "brand_c",
      payload: { watchId: "w_clinton" },
      dedupe: true,
    });
  });
});
