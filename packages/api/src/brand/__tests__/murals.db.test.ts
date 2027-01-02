import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Mural review for brands (docs/mural-review): its own platform's murals only, no coins, nobody's
 * name. Real database, like the other `.db.test.ts` files (HUNT_TEST_DATABASE_URL).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;
const run = `mur${Date.now()}`;
const [WADZZO, SMALL, WAITING, ADMIN, FAN] = [
  "-wadzzo",
  "-small",
  "-waiting",
  "-admin",
  "-fan",
].map((x) => run + x) as [string, string, string, string, string];

describe.skipIf(!local)("mural review for brands", async () => {
  if (!local) return;
  vi.stubEnv("SKIP_ENV_VALIDATION", "1");
  const { Keypair } = await import("@stellar/stellar-sdk");
  const secret = Keypair.random().secret();
  for (const k of ["MOTHER_SECRET", "STORAGE_SECRET"]) vi.stubEnv(k, secret);
  for (const k of ["PINATA_JWT", "SQUARE_ACCESS_TOKEN", "SQUARE_ENVIRONMENT"])
    vi.stubEnv(k, "test");
  vi.stubEnv("NEXT_PUBLIC_HOME_DOMAIN", "test");
  vi.stubEnv("NEXT_PUBLIC_URL", "http://localhost");

  const { db } = await import("@wadzzo/db/server");
  const { appRouter } = await import("../router");

  /** Signed in on Wadzzo's portal, which shows admins every platform. */
  const as = async (id: string) =>
    appRouter.createCaller({
      db,
      platform: await db.platform.findUniqueOrThrow({ where: { id: "wadzzo" } }),
      session: { user: { id }, expires: "" },
      headers: new Headers(),
    } as never);
  const mural = (id: string, platformId: string, extra = {}) =>
    db.mural.create({
      data: {
        id: run + id,
        autoTitle: id,
        latitude: 41,
        longitude: -90,
        coverUrl: "https://x.test/a.png",
        status: "PENDING",
        discovererId: FAN,
        platformId,
        scans: {
          create: {
            userId: FAN,
            latitude: 41.0001,
            longitude: -90.0001,
            accuracyM: 5,
            timeZone: "UTC",
            localDay: "2027-01-02",
            keyframes: ["https://x.test/a.png", "https://x.test/b.png"],
            vision: {},
            platform: "web",
            discoveryRank: 1,
            coinsAwarded: 60,
          },
        },
        ...extra,
      },
    });
  const status = async (id: string) =>
    (await db.mural.findUniqueOrThrow({ where: { id: run + id } })).status;

  beforeAll(async () => {
    await db.platform.createMany({
      data: [
        { id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" },
        { id: "aeSmall", name: "S", isRoot: false, webUrl: "xs", brandUrl: "ys" },
      ],
      skipDuplicates: true,
    });
    await db.user.createMany({
      data: [WADZZO, SMALL, WAITING, ADMIN, FAN].map((id) => ({ id, name: `name-${id}` })),
    });
    await db.creator.createMany({
      data: [
        [WADZZO, "wadzzo", true],
        [SMALL, "aeSmall", true],
        [WAITING, "wadzzo", null],
      ].map(([id, platformId, approved]) => ({
        id,
        name: id,
        storagePub: "s",
        storageSecret: "s",
        aprovalSend: true,
        approved,
        platformId,
      })) as never,
    });
    await db.admin.create({ data: { id: ADMIN } });
    await mural("one", "wadzzo");
    await mural("two", "aeSmall");
    await mural("fraud", "wadzzo", { status: "REJECTED", rejectReason: "FRAUD" });
  });
  afterAll(async () => {
    const ids = [WADZZO, SMALL, WAITING, ADMIN, FAN];
    await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await db.mural.deleteMany({ where: { id: { startsWith: run } } });
    await db.admin.deleteMany({ where: { id: ADMIN } });
    await db.creator.deleteMany({ where: { id: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });

  const mine = async (id: string) =>
    (await (await as(id)).murals.list({ status: "PENDING" })).murals
      .map((m) => m.id)
      .filter((m) => m.startsWith(run));

  it("shows each brand its own platform's murals, also on Wadzzo's portal", async () => {
    expect(await mine(WADZZO)).toEqual([`${run}one`]);
    expect(await mine(SMALL)).toEqual([`${run}two`]);
  });

  it("refuses brands that aren't approved, and fans", async () => {
    for (const id of [WAITING, FAN]) await expect((await as(id)).murals.counts()).rejects.toThrow();
  });

  it("can't open, decide or edit another platform's mural", async () => {
    const c = await as(WADZZO);
    const id = `${run}two`;
    await expect(c.murals.byId({ id })).rejects.toThrow();
    await expect(c.murals.decide({ ids: [id], status: "APPROVED" })).rejects.toThrow();
    await expect(c.murals.edit({ id, title: "x", artist: null })).rejects.toThrow();
    expect(await status("two")).toBe("PENDING");
  });

  it("says nothing about the people who scanned it", async () => {
    const c = await as(WADZZO);
    const seen = JSON.stringify([
      await c.murals.byId({ id: `${run}one` }),
      await c.murals.list({ status: "PENDING" }),
    ]);
    expect(seen).not.toContain(FAN);
    expect(seen).not.toMatch(/41\.0001|accuracyM|coins/);
    expect(seen).toContain("https://x.test/b.png");
  });

  it("approves, moves back, rejects and edits, with the brand in the Audit log", async () => {
    const c = await as(WADZZO);
    const ids = [`${run}one`];
    await c.murals.decide({ ids, status: "APPROVED" });
    expect(await status("one")).toBe("APPROVED");
    await c.murals.decide({ ids, status: "PENDING" });
    await c.murals.decide({ ids, status: "REJECTED", reason: "NOT_A_MURAL" });
    expect(await status("one")).toBe("REJECTED");
    await c.murals.edit({ id: ids[0]!, title: "Blue wall", artist: "Ana" });
    const log = await db.auditLog.findMany({
      where: { actorId: WADZZO },
      orderBy: { createdAt: "asc" },
    });
    expect(log.map((l) => l.action)).toEqual([
      "mural.approved",
      "mural.pending",
      "mural.rejected",
      "mural.edit",
    ]);
  });

  it("leaves fraud, and the coins it moves, to admins", async () => {
    const c = await as(WADZZO);
    await expect(
      c.murals.decide({ ids: [`${run}one`], status: "REJECTED", reason: "FRAUD" }),
    ).rejects.toThrow("Only an admin");
    await expect(c.murals.decide({ ids: [`${run}fraud`], status: "PENDING" })).rejects.toThrow(
      "Only an admin",
    );
    expect(await status("fraud")).toBe("REJECTED");
    await (await as(ADMIN)).admin.murals.decide({ ids: [`${run}fraud`], status: "PENDING" });
    expect(await status("fraud")).toBe("PENDING");
  });
});
