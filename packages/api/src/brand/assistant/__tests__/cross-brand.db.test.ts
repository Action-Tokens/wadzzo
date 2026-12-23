import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Brand A may never read or change brand B's things through the assistant (docs/assistant).
 * Runs only when HUNT_TEST_DATABASE_URL names an empty local database with the schema (see
 * docs/hunts/README.md, Tests).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));

const PLATFORM = { id: "wadzzo", name: "Wadzzo", isRoot: true, active: true };
const A = "brandA";
const B = "brandB";

/** Brand B's records, made in beforeAll. */
type Seed = { itemId: number; layerId: string; announcementId: string };

/** For each catalogue function that takes ids: brand B's input, used while signed in as A. */
const CROSS_BRAND: Record<string, (b: Seed) => unknown> = {
  "fan.item.get": (b) => ({ assetId: b.itemId }),
  "fan.item.update": (b) => ({
    assetId: b.itemId,
    name: "Taken",
    description: "",
    thumbnail: "https://example.com/t.png",
    price: 1,
    priceUSD: 1,
    limit: null,
    royaltyPercent: 0,
  }),
  "events.setPinned": (b) => ({ id: b.announcementId, pinned: true }),
  "maps.hunt.list": () => ({ creatorId: B }),
  "maps.layer.list": () => ({ creatorId: B }),
  "maps.layer.update": (b) => ({ id: b.layerId, name: "Taken", icon: "Pill", color: "#111111" }),
  "maps.shape.list": () => ({ creatorId: B }),
  "maps.template.list": () => ({ creatorId: B }),
  "maps.report.summary": () => ({ creatorId: B }),
  "homeArea.brand": () => ({ creatorId: B }),
};

describe.skipIf(!local)("the assistant and other brands' things", async () => {
  if (!local) return;
  vi.stubEnv("SKIP_ENV_VALIDATION", "1");
  vi.stubEnv("STORAGE_SECRET", process.env.MOTHER_SECRET ?? "");
  for (const k of [
    "PINATA_JWT",
    "SQUARE_ACCESS_TOKEN",
    "SQUARE_ENVIRONMENT",
    "NEXT_PUBLIC_HOME_DOMAIN",
  ])
    vi.stubEnv(k, "test");
  vi.stubEnv("NEXT_PUBLIC_URL", "http://localhost");

  const { db } = await import("@wadzzo/db/server");
  const { CATALOGUE } = await import("../catalogue");
  const { mayUseEngine, runCatalogue, assistantSession } = await import("../run");
  const seed = {} as Seed;

  const asA = async () => ({
    db,
    platform: PLATFORM as never,
    session: await assistantSession(db, A),
  });

  beforeAll(async () => {
    await db.platform.createMany({
      data: [{ id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" }],
      skipDuplicates: true,
    });
    await db.user.createMany({ data: [A, B, "crossAdmin"].map((id) => ({ id })) });
    for (const id of [A, B])
      await db.creator.create({
        data: {
          id,
          name: id,
          storagePub: "s",
          storageSecret: "s",
          aprovalSend: true,
          approved: true,
          platformId: "wadzzo",
        } as never,
      });
    await db.admin.create({ data: { id: "crossAdmin" } });
    const item = await db.asset.create({
      data: {
        id: 9101,
        name: "B's prize",
        code: "BPRIZE",
        issuer: "G",
        mediaType: "IMAGE",
        thumbnail: "t",
        mediaUrl: "m",
        creatorId: B,
      } as never,
    });
    seed.itemId = item.id;
    const layer = await db.pinLayer.create({
      data: { platformId: "wadzzo", creatorId: B, name: "B layer", icon: "Pill", color: "#000000" },
    });
    seed.layerId = layer.id;
    const ann = await db.creatorAnnouncement.create({
      data: { creatorId: B, title: "B news", body: "b", platformId: "wadzzo" } as never,
    });
    seed.announcementId = ann.id;
  });
  afterAll(() => db.$disconnect());

  it("has a cross-brand case for every function that takes ids", () => {
    for (const e of CATALOGUE.filter((c) => c.takesIds))
      expect(CROSS_BRAND[e.id], e.id).toBeDefined();
  });

  it.each(Object.keys(CROSS_BRAND))("%s can't reach brand B's things", async (id) => {
    const before = JSON.stringify(await snapshot());
    const ran = await runCatalogue(await asA(), id, CROSS_BRAND[id]!(seed), {
      allowChange: true,
    }).then(
      (r) => r.data,
      (err: Error) => {
        // Refused for being brand B's, not for a badly formed input (that would prove nothing).
        expect(err.message, id).not.toMatch(/^\s*\[\s*\{/); // an input-problems list
        return "refused";
      },
    );
    if (ran !== "refused") {
      const text = JSON.stringify(ran) ?? "";
      for (const mark of [
        B,
        String(seed.itemId),
        seed.layerId,
        seed.announcementId,
        "B's prize",
        "B layer",
        "B news",
      ])
        expect(text.includes(`"${mark}"`), `${id} returned ${mark}`).toBe(false);
    }
    expect(JSON.stringify(await snapshot())).toBe(before);
  });

  it("lets brand A read and change its own things (so the refusals above mean something)", async () => {
    const own = await db.pinLayer.create({
      data: { platformId: "wadzzo", creatorId: A, name: "A layer", icon: "Pill", color: "#000000" },
    });
    const mine = await db.asset.create({
      data: {
        id: 9102,
        name: "A's prize",
        code: "APRIZE",
        issuer: "G",
        mediaType: "IMAGE",
        thumbnail: "t",
        mediaUrl: "m",
        creatorId: A,
      } as never,
    });
    const layers = await runCatalogue(
      await asA(),
      "maps.layer.list",
      { creatorId: A },
      { allowChange: false },
    );
    expect(JSON.stringify(layers.data)).toContain("A layer");
    const item = await runCatalogue(
      await asA(),
      "fan.item.get",
      { assetId: mine.id },
      { allowChange: false },
    );
    expect(JSON.stringify(item.data)).toContain("APRIZE");
    await runCatalogue(
      await asA(),
      "maps.layer.update",
      { id: own.id, name: "A renamed", icon: "Pill", color: "#000000" },
      { allowChange: true },
    );
    expect((await db.pinLayer.findUnique({ where: { id: own.id } }))?.name).toBe("A renamed");
    const items = await runCatalogue(await asA(), "fan.asset.myAssets", undefined, {
      allowChange: false,
    });
    expect(JSON.stringify(items.data)).toContain("APRIZE");
  });

  it("won't change anything when changes aren't allowed", async () => {
    await expect(
      runCatalogue(
        await asA(),
        "maps.layer.update",
        { id: "x", name: "y" },
        { allowChange: false },
      ),
    ).rejects.toThrow();
  });

  it("refuses functions that aren't in the catalogue", async () => {
    await expect(
      runCatalogue(await asA(), "admin.user.list", {}, { allowChange: true }),
    ).rejects.toThrow();
  });

  it("is only for the brand itself, never an admin or another brand", async () => {
    expect(await mayUseEngine(db, { userId: A, creatorId: A })).toBe(true);
    expect(await mayUseEngine(db, { userId: "crossAdmin", creatorId: A })).toBe(false);
    expect(await mayUseEngine(db, { userId: A, creatorId: B })).toBe(false);
  });

  async function snapshot() {
    const [item, layer, ann] = await Promise.all([
      db.asset.findUnique({ where: { id: seed.itemId } }),
      db.pinLayer.findUnique({ where: { id: seed.layerId } }),
      db.creatorAnnouncement.findUnique({ where: { id: seed.announcementId } }),
    ]);
    return { item, layer, ann };
  }
});
