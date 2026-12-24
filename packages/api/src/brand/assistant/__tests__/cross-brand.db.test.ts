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
type Seed = {
  itemId: number;
  layerId: string;
  announcementId: string;
  huntId: string;
  templateId: string;
  shapeId: string;
  embedId: string;
  qrId: string;
  pinId: string;
  locationId: string;
  hotspotId: string;
  dropId: string;
  mapId: string;
  tierId: number;
  postId: number;
  commentId: number;
  annCommentId: string;
  bountyId: number;
  entryId: number;
};

const TIER = { name: "Taken", features: ["x"], price: 5 };

/** A whole, valid embed (so a refusal is about whose it is, not a bad input). */
const EMBED = {
  name: "Taken",
  enabled: true,
  centerLat: 23.8,
  centerLng: 90.4,
  zoom: 12,
  userLocation: false,
  gestureMode: "COOPERATIVE",
  theme: "AUTO",
  accentColor: "#111111",
  pinSource: "CREATOR",
  pinTypes: [],
  showFilterChips: false,
  showSearch: false,
  showNearby: false,
  showMurals: false,
  eventsLabel: "Events",
  eventsUrl: null,
  bountiesLabel: "Bounties",
  bountiesUrl: null,
  allowedDomains: [],
};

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
  "maps.hunt.submit": (b) => ({ id: b.huntId }),
  "maps.hunt.end": (b) => ({ id: b.huntId }),
  "maps.hunt.duplicate": (b) => ({ id: b.huntId }),
  "maps.hunt.delete": (b) => ({ id: b.huntId }),
  "maps.layer.create": () => ({ creatorId: B, name: "Taken", icon: "Pill", color: "#111111" }),
  "maps.layer.delete": (b) => ({ id: b.layerId }),
  "maps.template.create": () => ({ creatorId: B, name: "Taken", formType: "PIN", data: {} }),
  "maps.template.update": (b) => ({ id: b.templateId, name: "Taken" }),
  "maps.template.duplicate": (b) => ({ id: b.templateId }),
  "maps.template.delete": (b) => ({ id: b.templateId }),
  "maps.shape.update": (b) => ({ id: b.shapeId, name: "Taken" }),
  "maps.shape.archive": (b) => ({ id: b.shapeId }),
  "maps.shape.delete": (b) => ({ id: b.shapeId }),
  "embeds.update": (b) => ({ id: b.embedId, data: EMBED }),
  "embeds.setEnabled": (b) => ({ id: b.embedId, enabled: false }),
  "embeds.duplicate": (b) => ({ id: b.embedId }),
  "embeds.delete": (b) => ({ id: b.embedId }),
  "qr.deleteQRItem": (b) => ({ id: b.qrId }),
  "qr.toggleQRItemStatus": (b) => ({ id: b.qrId }),
  "qr.updateQRItem": (b) => ({ id: b.qrId, title: "Taken" }),
  "maps.custom.rename": (b) => ({ id: b.mapId, name: "Taken" }),
  "maps.custom.publish": (b) => ({ id: b.mapId }),
  "maps.custom.unpublish": (b) => ({ id: b.mapId }),
  "maps.custom.revert": (b) => ({ id: b.mapId, version: 1 }),
  "maps.custom.delete": (b) => ({ id: b.mapId }),
  "maps.pin.updateLocationGroup": (b) => ({ id: b.pinId, title: "Taken" }),
  "maps.pin.deleteLocationGroup": (b) => ({ id: b.pinId }),
  "maps.pin.bulkDeleteLocationGroups": (b) => ({ ids: [b.pinId] }),
  "maps.pin.toggleAutoCollect": (b) => ({ id: b.locationId, isAutoCollect: true }),
  "maps.pin.toggleHotspotActive": (b) => ({ id: b.hotspotId }),
  "maps.pin.deleteHotspotDropGroup": (b) => ({ locationGroupId: b.dropId, hotspotId: b.hotspotId }),
  "homeArea.saveBrand": () => ({ creatorId: B, area: null }),
  "fan.member.editTierModal": (b) => ({ ...TIER, id: b.tierId }),
  "fan.member.deleteTier": (b) => ({ id: b.tierId }),
  "fan.post.deletePost": (b) => b.postId,
  "fan.post.deleteComment": (b) => b.commentId,
  "events.deleteComment": (b) => ({ kind: "announcement", commentId: b.annCommentId }),
  "bounty.Bounty.updateBounty": (b) => ({
    BountyId: b.bountyId,
    title: "Taken",
    requiredBalance: 0,
    content: "Taken",
  }),
  "bounty.Bounty.updateBountySubmissionStatus": (b) => ({
    creatorId: B,
    submissionId: b.entryId,
    status: "APPROVED",
  }),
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
    const { hunts } = await import("../../server/hunts");
    const { plainHuntMap } = await import("@wadzzo/schemas/hunt");
    const start = { lat: 23.8, lng: 90.4 };
    const spots = [
      { lat: 23.81, lng: 90.41, title: "B one", clue: "b" },
      { lat: 23.82, lng: 90.42, title: "B two", clue: "b" },
    ];
    const bHunt = await hunts(db).save(
      { creatorId: B, platformId: "wadzzo" },
      {
        title: "B hunt",
        order: "ORDERED",
        startDate: new Date(),
        endDate: new Date(Date.now() + 86_400_000 * 30),
        spots,
        map: plainHuntMap(start, 2),
      },
    );
    seed.huntId = bHunt.id;
    seed.templateId = (
      await db.pinTemplate.create({
        data: { creatorId: B, platformId: "wadzzo", name: "B template", formType: "PIN", data: {} },
      })
    ).id;
    seed.shapeId = (
      await db.pinShape.create({
        data: { creatorId: B, platformId: "wadzzo", name: "B shape", path: "M0 0L10 0L5 10Z" },
      })
    ).id;
    seed.embedId = (
      await db.mapEmbed.create({
        data: { creatorId: B, platformId: "wadzzo", name: "B embed", centerLat: 1, centerLng: 1 },
      })
    ).id;
    seed.qrId = (
      await db.qRItem.create({
        data: {
          creatorId: B,
          platformId: "wadzzo",
          title: "B qr",
          modelUrl: "https://example.com/m.glb",
          startDate: new Date(),
          endDate: new Date(Date.now() + 86_400_000),
          qrCode: "q",
        },
      })
    ).id;
    const place = {
      creatorId: B,
      startDate: new Date(),
      endDate: new Date(Date.now() + 86_400_000),
      latitude: 1,
      longitude: 1,
      radius: 10,
    };
    const pin = await db.locationGroup.create({
      data: {
        ...place,
        title: "B pin",
        locations: { create: { latitude: 1, longitude: 1, autoCollect: false } },
      },
      include: { locations: true },
    });
    seed.pinId = pin.id;
    seed.locationId = pin.locations[0]!.id;
    seed.hotspotId = (
      await db.hotspot.create({
        data: {
          creatorId: B,
          dropEveryDays: 1,
          pinDurationDays: 1,
          hotspotStartDate: new Date(),
          hotspotEndDate: new Date(Date.now() + 86_400_000),
          shape: "circle",
          geoJson: {},
        },
      })
    ).id;
    seed.dropId = (
      await db.locationGroup.create({
        data: { ...place, title: "B drop", hotspotId: seed.hotspotId },
      })
    ).id;
    seed.mapId = (
      await db.customMap.create({
        data: { creatorId: B, platformId: "wadzzo", name: "B map", template: "t", draft: {} },
      })
    ).id;
    seed.tierId = (
      await db.subscription.create({ data: { creatorId: B, name: "B tier", price: 5 } })
    ).id;
    const post = await db.post.create({
      data: {
        creatorId: B,
        content: "B post",
        comments: { create: { userId: B, content: "B comment" } },
      },
      include: { comments: true },
    });
    seed.postId = post.id;
    seed.commentId = post.comments[0]!.id;
    seed.annCommentId = (
      await db.announcementComment.create({
        data: { announcementId: seed.announcementId, userId: B, content: "B said" },
      })
    ).id;
    const bounty = await db.bounty.create({
      data: {
        creatorId: B,
        title: "B bounty",
        description: "d",
        priceInUSD: 1,
        priceInBand: 1,
        totalWinner: 1,
        requiredBalance: 0,
        submissions: { create: { userId: B, content: "B entry" } },
      },
      include: { submissions: true },
    });
    seed.bountyId = bounty.id;
    seed.entryId = bounty.submissions[0]!.id;
  });
  afterAll(() => db.$disconnect());

  it("has a cross-brand case for every function that takes ids", () => {
    for (const e of CATALOGUE.filter((c) => c.takesIds))
      expect(CROSS_BRAND[e.id], e.id).toBeDefined();
  });

  it.each(Object.keys(CROSS_BRAND))("%s can't reach brand B's things", async (id) => {
    // A row proves something only for a listed function (else it is refused as "not listed").
    expect(
      CATALOGUE.some((e) => e.id === id),
      `${id} is in the catalogue`,
    ).toBe(true);
    const before = JSON.stringify(await snapshot());
    const ran = await runCatalogue(await asA(), id, CROSS_BRAND[id]!(seed), {
      allowChange: true,
    }).then(
      (r) => r.data,
      (err: Error) => {
        // Refused for being brand B's, not for a badly formed input (that would prove nothing).
        expect(err.message, id).not.toMatch(/^\s*\[\s*\{/); // an input-problems list
        expect(err.message, id).not.toBe("This action isn't available any more.");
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
        seed.huntId,
        "B hunt",
        seed.templateId,
        seed.shapeId,
        seed.embedId,
        seed.qrId,
        "B template",
        "B shape",
        "B embed",
        "B qr",
        seed.pinId,
        seed.hotspotId,
        seed.mapId,
        "B pin",
        "B map",
        "B tier",
        "B post",
        "B bounty",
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

  it("is for the brand itself or an admin acting for it, never another brand", async () => {
    expect(await mayUseEngine(db, { userId: A, creatorId: A })).toBe(true);
    // An admin of the brand's platform acts for it (as the brand: docs/assistant).
    expect(await mayUseEngine(db, { userId: "crossAdmin", creatorId: A })).toBe(true);
    expect(await mayUseEngine(db, { userId: A, creatorId: B })).toBe(false);
  });

  async function snapshot() {
    const mineB = { where: { creatorId: B }, orderBy: { id: "asc" as const } };
    const [
      item,
      layer,
      ann,
      huntsOfB,
      layers,
      templates,
      shapes,
      embeds,
      qrs,
      pins,
      spots,
      maps,
      home,
      tiers,
      posts,
      annComments,
      bounties,
    ] = await Promise.all([
      db.asset.findUnique({ where: { id: seed.itemId } }),
      db.pinLayer.findUnique({ where: { id: seed.layerId } }),
      db.creatorAnnouncement.findUnique({ where: { id: seed.announcementId } }),
      db.hunt.findMany({
        where: { creatorId: B },
        include: { stops: true },
        orderBy: { id: "asc" },
      }),
      db.pinLayer.findMany(mineB),
      db.pinTemplate.findMany(mineB),
      db.pinShape.findMany(mineB),
      db.mapEmbed.findMany(mineB),
      db.qRItem.findMany(mineB),
      db.locationGroup.findMany({ ...mineB, include: { locations: true } }),
      db.hotspot.findMany(mineB),
      db.customMap.findMany(mineB),
      db.creator.findUnique({ where: { id: B }, select: { homeArea: true, homeAreaName: true } }),
      db.subscription.findMany(mineB),
      db.post.findMany({ ...mineB, include: { comments: true } }),
      db.announcementComment.findMany({ where: { userId: B }, orderBy: { id: "asc" } }),
      db.bounty.findMany({ ...mineB, include: { submissions: true } }),
    ]);
    return {
      item,
      layer,
      ann,
      huntsOfB,
      layers,
      templates,
      shapes,
      embeds,
      qrs,
      pins,
      spots,
      maps,
      home,
      tiers,
      posts,
      annComments,
      bounties,
    };
  }
});
