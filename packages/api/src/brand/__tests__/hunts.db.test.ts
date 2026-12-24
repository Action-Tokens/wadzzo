import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { SaveHuntInput } from "@wadzzo/schemas/hunt";

/**
 * Hunts end to end against a real database, because what matters here is in the queries. Runs only
 * when HUNT_TEST_DATABASE_URL names an empty database on this computer that has the schema:
 *
 *   docker exec wadzzo-dev-db createdb -U wadzzo hunt_test
 *   DATABASE_URL=postgresql://wadzzo:wadzzo@127.0.0.1:55433/hunt_test pnpm --filter @wadzzo/db exec prisma db push
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = !!url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
if (local) process.env.DATABASE_URL = url;

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("../../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));
vi.mock("@wadzzo/storage", () => ({
  createOptimizedImage: vi.fn(async (u: string) => `${u}?small`),
  isOwnS3Url: (u: string) => u.startsWith("https://bucket/"),
}));

const PLATFORM = { id: "wadzzo", name: "Wadzzo", isRoot: true, active: true };
const BRAND = { creatorId: "brand", platformId: "wadzzo" };
const DAY = 86_400_000;

describe.skipIf(!local)("hunts on a real database", async () => {
  if (!local) return;
  const { db } = await import("@wadzzo/db/server");
  const { hunts, huntSpotProblem } = await import("../server/hunts");
  const { huntsRouter } = await import("../../ar/routers/hunts");
  const { assertHuntCollectable, hiddenByHunt, onPublicMaps, recordHuntCollect } =
    await import("../../ar/server/hunts");
  const { huntPicture } = await import("@wadzzo/schemas/hunt");
  const { pictureKey } = await import("@wadzzo/geo/hunt-paper");

  const service = hunts(db);
  const fan = (id: string | null) =>
    huntsRouter.createCaller({
      db,
      platform: PLATFORM,
      session: id ? { user: { id } } : null,
      headers: new Headers(),
    } as never);

  const input = (over: Partial<SaveHuntInput> = {}): SaveHuntInput => {
    const h: SaveHuntInput = {
      title: "The Lost Harbour",
      description: "Find it",
      coverImage: "https://bucket/cover.jpg",
      order: "ORDERED",
      startDate: new Date(Date.now() - DAY),
      endDate: new Date(Date.now() + 30 * DAY),
      spots: [1, 2, 3].map((n) => ({
        title: `Spot ${n}`,
        clue: `Clue ${n}`,
        lat: 38.97 + n / 1000,
        lng: -76.49,
      })),
      map: { v: 1, start: { lat: 38.97, lng: -76.492 }, bends: [], drawings: [], pictureOf: null },
      mapImage: "https://bucket/map.jpg",
      reward: { assetId: 1, limit: 5 },
      ...over,
    };
    h.map = { ...h.map, pictureOf: pictureKey(huntPicture(h)!) };
    return h;
  };
  /** The hunt as the maker would send it back. */
  const again = (h: Awaited<ReturnType<typeof service.get>>, over: Partial<SaveHuntInput> = {}) =>
    ({
      ...input(),
      id: h.id,
      startDate: h.startDate,
      endDate: h.endDate,
      map: h.map!,
      spots: h.spots.map((s) => ({ ...s, id: s.id ?? undefined })),
      ...over,
    }) satisfies SaveHuntInput;
  const live = async (over: Partial<SaveHuntInput> = {}) => {
    const h = await service.save(BRAND, input(over));
    return service.submit(h.id);
  };
  const collect = async (userId: string, h: { spots: { id: string | null }[] }, i: number) => {
    const group = h.spots[i]!.id!;
    await assertHuntCollectable(db, userId, group);
    const at = await db.location.findFirstOrThrow({ where: { locationGroupId: group } });
    await db.locationConsumer.create({
      data: { userId, locationId: at.id, platformId: "wadzzo", redeemCode: randomUUID() },
    });
    await recordHuntCollect(db, userId, group, "wadzzo");
  };

  beforeAll(async () => {
    await db.platform.createMany({
      data: [{ id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" }],
      skipDuplicates: true,
    });
    await db.user.createMany({ data: ["brand", "other", "fan1", "fan2"].map((id) => ({ id })) });
    for (const id of ["brand", "other"])
      await db.creator.create({
        data: { id, name: id, storagePub: "s", storageSecret: "s", aprovalSend: false },
      });
    await db.asset.create({
      data: {
        id: 1,
        name: "Prize",
        code: "PRIZE",
        issuer: "G",
        mediaType: "IMAGE",
        thumbnail: "t",
        mediaUrl: "m",
        creatorId: "brand",
      } as never,
    });
  });
  afterAll(() => db.$disconnect());

  it("makes each spot a plain public pin, exactly where it was put", async () => {
    const h = await service.save(BRAND, input());
    expect(h.status).toBe("DRAFT");
    expect(h.spots.map((s) => s.title)).toEqual(["Spot 1", "Spot 2", "Spot 3"]);
    const pin = await db.locationGroup.findUniqueOrThrow({
      where: { id: h.spots[0]!.id! },
      include: { locations: true },
    });
    expect(pin).toMatchObject({
      huntOwnerId: h.id,
      privacy: "PUBLIC",
      layerId: null,
      limit: 999_999,
    });
    expect(pin.locations).toHaveLength(1);
    expect(pin.locations[0]).toMatchObject({
      latitude: 38.971,
      longitude: -76.49,
      autoCollect: false,
    });
    expect(h.path).toHaveLength(3);
    expect(h.estMinutes).toBeGreaterThanOrEqual(9);
  });

  it("saves a hunt fans can collect in any order, and reads it back", async () => {
    const h = await service.save(BRAND, input({ order: "ANY" }));
    expect(h.order).toBe("ANY");
    expect((await db.hunt.findUniqueOrThrow({ where: { id: h.id } })).order).toBe("ANY");
  });

  it("won't promise more copies of the reward than the item has", async () => {
    await db.asset.create({
      data: {
        id: 2,
        name: "Few",
        code: "FEWCOPIES",
        issuer: "G",
        mediaType: "IMAGE",
        thumbnail: "t",
        mediaUrl: "m",
        creatorId: "brand",
        limit: 10,
      } as never,
    });
    await expect(service.save(BRAND, input({ reward: { assetId: 2, limit: 11 } }))).rejects.toThrow(
      /10/,
    );
    const h = await service.save(BRAND, input({ reward: { assetId: 2, limit: 10 } }));
    expect(h.reward?.limit).toBe(10);
  });

  it("keeps the same pin when a spot moves, and removes one that is deleted", async () => {
    const h = await service.save(BRAND, input());
    const spots = h.spots.map((s) => ({ ...s, id: s.id! }));
    spots[0]!.lat += 0.002;
    const saved = await service.save(BRAND, again(h, { spots: spots.slice(0, 2) }));
    expect(saved.spots.map((s) => s.id)).toEqual(spots.slice(0, 2).map((s) => s.id));
    const at = await db.location.findFirstOrThrow({ where: { locationGroupId: spots[0]!.id } });
    expect(at.latitude).toBeCloseTo(38.973);
    expect(await db.locationGroup.count({ where: { id: spots[2]!.id } })).toBe(0);
  });

  it("draws each spot in the look chosen for it, the brand's own shapes included", async () => {
    const own = await db.pinShape.create({
      data: {
        creatorId: "brand",
        name: "Anchor",
        path: "M10 10 L90 10 L50 90 Z",
        anchor: "bottom",
      },
    });
    const look = { shape: own.id, fill: "PIN" as const, color: "#ef4444", autoBadge: true };
    const first = input();
    const h = await service.save(BRAND, {
      ...first,
      spots: first.spots.map((s, i) => (i ? s : { ...s, look })),
    });
    expect(h.spots[0]!.look).toMatchObject(look);
    expect(h.spots[1]!.look).toMatchObject({ shape: "circle", fill: "BRAND" });

    // A save that doesn't mention the look leaves it; one that does changes it.
    const kept = await service.save(
      BRAND,
      again(h, { spots: again(h).spots.map((s) => ({ ...s, look: undefined })) }),
    );
    expect(kept.spots[0]!.look).toMatchObject(look);
    const star = { ...look, shape: "star" };
    const changed = await service.save(
      BRAND,
      again(kept, { spots: again(kept).spots.map((s) => ({ ...s, look: star })) }),
    );
    expect(changed.spots.map((s) => s.look.shape)).toEqual(["star", "star", "star"]);
    expect((await service.duplicate(kept.id)).spots[2]!.look.shape).toBe("star");

    await expect(
      service.save(
        { ...BRAND, creatorId: "other" },
        { ...first, reward: null, spots: first.spots.map((s) => ({ ...s, look })) },
      ),
    ).rejects.toThrow(/shape isn't available/);
  });

  it("refuses a pin that isn't this hunt's, and a map picture from elsewhere", async () => {
    const h = await service.save(BRAND, input());
    await expect(
      service.save(BRAND, input({ spots: h.spots.map((s) => ({ ...s, id: s.id! })) })),
    ).rejects.toThrow(/isn't in this hunt/);
    await expect(service.save(BRAND, input({ mapImage: "https://evil/map.jpg" }))).rejects.toThrow(
      /map/i,
    );
  });

  it("won't take a stale map to review, whatever the browser says", async () => {
    const h = await service.save(BRAND, input());
    const moved = h.spots.map((s, i) => ({ ...s, id: s.id!, lat: s.lat + (i ? 0 : 0.01) }));
    await service.save(BRAND, again(h, { spots: moved }));
    await expect(service.submit(h.id)).rejects.toThrow(/Create the map again/);
  });

  // Hunts still in review from before publishing needed no approval.
  const inReview = async () => {
    const h = await service.save(BRAND, input());
    await db.hunt.update({ where: { id: h.id }, data: { status: "PENDING" } });
    return h;
  };

  it("takes a hunt still in review back to a draft when it is changed", async () => {
    const h = await inReview();
    const saved = await service.save(BRAND, again(h, { description: "New" }));
    expect(saved.status).toBe("DRAFT");
    await expect(service.approve(h.id)).rejects.toThrow(/isn't in review/);
  });

  it("lets an admin still approve a hunt that was in review", async () => {
    const h = await inReview();
    await expect(service.approve(h.id)).resolves.toMatchObject({ status: "LIVE" });
  });

  it("goes live when published, with no review, and only then shows its spots", async () => {
    const h = await service.save(BRAND, input());
    expect(await hiddenByHunt(db, h.spots[0]!.id!)).toBe(true);
    const published = await service.submit(h.id);
    expect(published.status).toBe("LIVE");
    expect(published.publishedAt).toBeTruthy();
    expect(await hiddenByHunt(db, h.spots[0]!.id!)).toBe(false);
    const reward = await db.hunt.findUniqueOrThrow({
      where: { id: h.id },
      select: { rewardGroup: { select: { approved: true } } },
    });
    expect(reward.rewardGroup?.approved).toBe(true);
  });

  it("public lists leave out draft spots, taken-down spots and the reward", async () => {
    const listed = (h: { spots: { id: string | null }[] }, title: string) =>
      db.locationGroup.count({
        where: {
          AND: [
            onPublicMaps(),
            {
              OR: [
                { id: { in: h.spots.map((s) => s.id!) } },
                { title: `${title} · finishing reward` },
              ],
            },
          ],
        },
      });
    const draft = await service.save(BRAND, input({ title: "Quiet draft" }));
    expect(await listed(draft, "Quiet draft")).toBe(0);
    const h = await live({ title: "Loud one" });
    expect(await listed(h, "Loud one")).toBe(3);
    await service.end(h.id);
    expect(await listed(h, "Loud one")).toBe(0);
  });

  it("marks its spots in the fans' pin list, so the camera never draws them as coins", async () => {
    const { pinsRouter } = await import("../../ar/routers/pins");
    const h = await live({ title: "Marked spots" });
    const pins = await pinsRouter
      .createCaller({ db, platform: PLATFORM, session: null, headers: new Headers() } as never)
      .list({ lat: 38.972, lng: -76.49, radiusKm: 1 });
    const groups = await db.location.findMany({
      where: { id: { in: pins.map((p) => p.id) } },
      select: { id: true, locationGroupId: true },
    });
    const spotIds = new Set(h.spots.map((s) => s.id));
    const spots = pins.filter((p) =>
      spotIds.has(groups.find((g) => g.id === p.id)?.locationGroupId ?? null),
    );
    expect(spots).toHaveLength(3);
    expect(spots.map((p) => p.hunt).sort((a, b) => a!.position - b!.position)).toEqual(
      [1, 2, 3].map((position) => ({ id: h.id, title: "Marked spots", position, total: 3 })),
    );
  });

  it("locks a live hunt except its words and a later end", async () => {
    const h = await live();
    await expect(service.save(BRAND, again(h, { title: "Other" }))).rejects.toThrow(/live/);
    const endDate = new Date(h.endDate.getTime() + DAY);
    const spots = h.spots.map((s) => ({ ...s, id: s.id!, clue: `${s.clue} better` }));
    const saved = await service.save(BRAND, again(h, { endDate, spots, description: "New" }));
    expect(saved).toMatchObject({ status: "LIVE", description: "New", endDate });
    expect(saved.spots[0]!.clue).toBe("Clue 1 better");
    const pins = await db.locationGroup.findMany({ where: { huntOwnerId: h.id } });
    expect(pins.every((p) => p.endDate.getTime() === endDate.getTime())).toBe(true);
  });

  it("is collected in order, joins by itself, finishes and gives its reward once", async () => {
    const h = await live();
    await expect(collect("fan1", h, 1)).rejects.toThrow(/Collect spot 1 first/);
    await collect("fan1", h, 0);
    const [mine] = await fan("fan1").mine();
    expect(mine).toMatchObject({
      id: h.id,
      progress: { done: 1, total: 3, next: 2, complete: false },
    });
    expect(mine!.spots[2]!.lockReason).toBe("Collect spot 2 first");
    await expect(fan("fan1").claimReward({ id: h.id })).rejects.toThrow(/Finish/);
    await collect("fan1", h, 1);
    await collect("fan1", h, 2);
    const done = await fan("fan1").get({ id: h.id });
    expect(done.progress.complete).toBe(true);
    expect(done.run?.completedAt).toBeTruthy();
    await fan("fan1").claimReward({ id: h.id });
    await expect(fan("fan1").claimReward({ id: h.id })).rejects.toThrow(/already/);
    expect((await service.stats(h.id)).spots.map((s) => s.collected)).toEqual([1, 1, 1]);
  });

  it("counts spots collected before Start is pressed", async () => {
    const h = await live();
    const at = await db.location.findFirstOrThrow({ where: { locationGroupId: h.spots[0]!.id! } });
    await db.locationConsumer.create({
      data: { userId: "fan2", locationId: at.id, platformId: "wadzzo", redeemCode: randomUUID() },
    });
    expect((await fan("fan2").start({ id: h.id })).progress.done).toBe(1);
  });

  it("ending it takes its spots down, and fans who joined still see their pieces", async () => {
    const h = await live();
    await collect("fan1", h, 0);
    await service.end(h.id);
    expect(await db.locationGroup.count({ where: { huntOwnerId: h.id, hidden: false } })).toBe(0);
    const seen = await fan("fan1").get({ id: h.id });
    expect(seen).toMatchObject({ ended: true, progress: { done: 1 } });
    await expect(fan("fan2").get({ id: h.id })).rejects.toThrow(/not found/i);
    await expect(fan(null).get({ id: h.id })).rejects.toThrow(/not found/i);
  });

  it("duplicates as a draft with new spots and the same map", async () => {
    const h = await live();
    const copy = await service.duplicate(h.id);
    expect(copy).toMatchObject({ status: "DRAFT", title: h.title, mapImage: h.mapImage, runs: 0 });
    expect(copy.spots.map((s) => s.title)).toEqual(h.spots.map((s) => s.title));
    expect(copy.spots.some((s) => h.spots.some((o) => o.id === s.id))).toBe(false);
    expect(copy.reward?.asset.id).toBe(1);
    await expect(service.submit(copy.id)).resolves.toMatchObject({ status: "LIVE" });
  });

  it("says why a hunt's pins can't be changed on their own", async () => {
    const h = await live();
    expect(await huntSpotProblem(db, [h.spots[0]!.id!])).toMatch(/The Lost Harbour/);
    await service.end(h.id);
    expect(await huntSpotProblem(db, [h.spots[0]!.id!])).toBeNull();
  });

  it("never shows fans an old trail without a paper map, and doesn't trip over it", async () => {
    const pin = await db.locationGroup.create({
      data: {
        creatorId: "brand",
        title: "Old",
        startDate: new Date(0),
        endDate: new Date(Date.now() + DAY),
        limit: 5,
        remaining: 5,
        approved: true,
        latitude: 38.97,
        longitude: -76.49,
        radius: 0,
        locations: { create: { latitude: 38.97, longitude: -76.49, autoCollect: false } },
      } as never,
    });
    const old = await db.hunt.create({
      data: {
        creatorId: "brand",
        title: "Old trail with a very long name indeed",
        path: [],
        status: "LIVE",
        startDate: new Date(0),
        endDate: new Date(Date.now() + DAY),
        minLat: 38,
        maxLat: 39,
        minLng: -77,
        maxLng: -76,
        stops: { create: { position: 1, locationGroupId: pin.id } },
      },
    });
    const area = { north: 39, south: 38, east: -76, west: -77 };
    expect((await fan(null).inArea(area)).some((t) => t.id === old.id)).toBe(false);
    expect((await fan(null).nearby({ lat: 38.97, lng: -76.49 })).some((t) => t.id === old.id)).toBe(
      false,
    );
    await expect(fan(null).get({ id: old.id })).rejects.toThrow(/not found/i);
    expect(await hiddenByHunt(db, pin.id)).toBe(false);
    const view = await service.get(old.id);
    expect(view.map).toBeNull();
    // Not a pin the hunt made, so it is never offered back as one of its spots.
    expect(view.spots[0]!.id).toBeNull();
    await service.end(old.id);
    expect((await db.locationGroup.findUniqueOrThrow({ where: { id: pin.id } })).hidden).toBe(
      false,
    );
  });

  describe("how many fans can play", () => {
    it("has no limit unless the brand sets one", async () => {
      expect((await service.save(BRAND, input())).maxPlayers).toBeNull();
      expect((await service.save(BRAND, input({ maxPlayers: 40 }))).maxPlayers).toBe(40);
    });

    it("keeps new fans out once full; the ones playing carry on", async () => {
      const h = await live({ maxPlayers: 1 });
      await collect("fan1", h, 0);
      await expect(collect("fan2", h, 0)).rejects.toThrow(/This hunt is full/);
      await expect(fan("fan2").start({ id: h.id })).rejects.toThrow(/This hunt is full/);
      await collect("fan1", h, 1);
      expect((await fan("fan1").start({ id: h.id })).progress.done).toBe(2);
    });

    it("can change while live, but not below the fans already playing", async () => {
      const h = await live({ maxPlayers: 5 });
      await fan("fan1").start({ id: h.id });
      await fan("fan2").start({ id: h.id });
      const saved = await service.get(h.id);
      await expect(service.save(BRAND, again(saved, { maxPlayers: 1 }))).rejects.toThrow(
        /2 fans are already playing/,
      );
      expect((await service.save(BRAND, again(saved, { maxPlayers: 2 }))).maxPlayers).toBe(2);
      const now = await service.get(h.id);
      expect((await service.save(BRAND, again(now, { maxPlayers: null }))).maxPlayers).toBeNull();
    });
  });

  it("won't delete a hunt fans have started", async () => {
    const h = await live();
    await fan("fan1").start({ id: h.id });
    await expect(service.remove(h.id)).rejects.toThrow(/end it/);
  });
});
