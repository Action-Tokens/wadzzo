import { beforeAll, describe, expect, it, vi } from "vitest";

import type { HuntDraft } from "@wadzzo/agent-contract";

/**
 * A hunt made in the assistant's chat (`create_hunt`, docs/assistant), on a real database. Runs
 * only when HUNT_TEST_DATABASE_URL names an empty local database with the schema
 * (docs/hunts/README.md, Tests).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/storage", () => ({
  createOptimizedImage: vi.fn(async (u: string) => `${u}?small`),
  isOwnS3Url: (u: string) => u.startsWith("https://bucket/"),
}));

const BRAND = "chatHuntBrand";
const DAY = 86_400_000;

describe.skipIf(!local)("a hunt made in the chat", async () => {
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
  const { executeAction } = await import("../server/agent/actions");
  const { huntPicture, plainHuntMap } = await import("@wadzzo/schemas/hunt");
  const { pictureKey } = await import("@wadzzo/geo/hunt-paper");

  const brand = { creatorId: BRAND, platformId: "wadzzo" };
  const hunt: HuntDraft = {
    title: "Park walk",
    start: { lat: 23.8, lng: 90.4 },
    spots: [
      { lat: 23.81, lng: 90.41, title: "The gate", clue: "Where you came in" },
      { lat: 23.82, lng: 90.42, title: "The pond", clue: "Ducks live here" },
    ],
    order: "ORDERED",
    startDate: new Date().toISOString(),
    endDate: new Date(Date.now() + 30 * DAY).toISOString(),
  };
  /** What the card's browser draws: the paper map's key for this name and these spots. */
  const keyFor = (title: string) =>
    pictureKey(huntPicture({ title, spots: hunt.spots, map: plainHuntMap(hunt.spots[0]!, 2) })!);

  beforeAll(async () => {
    await db.platform.createMany({
      data: [{ id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" }],
      skipDuplicates: true,
    });
    await db.user.create({ data: { id: BRAND } });
    await db.creator.create({
      data: {
        id: BRAND,
        name: "C",
        storagePub: "s",
        storageSecret: "s",
        aprovalSend: true,
        approved: true,
        platformId: "wadzzo",
      } as never,
    });
  });

  it("is published with the brand's name, clues, cover and the drawn map", async () => {
    const r = await executeAction(
      db,
      brand,
      { type: "create_hunt", hunt },
      {
        draft: {
          title: "Duck hunt",
          spots: [{ clue: "Start where you came in" }, {}],
          coverImage: "https://bucket/cover.jpg",
          mapImage: "https://bucket/map.jpg",
          pictureOf: keyFor("Duck hunt"),
        },
      },
    );
    expect(r.message).toBe("Hunt “Duck hunt” published.");
    const saved = await db.hunt.findUniqueOrThrow({ where: { id: r.id } });
    expect(saved).toMatchObject({ title: "Duck hunt", status: "LIVE", creatorId: BRAND });
    const stops = await db.huntStop.findMany({
      where: { huntId: r.id },
      orderBy: { position: "asc" },
      select: { clue: true, locationGroup: { select: { title: true } } },
    });
    expect(stops.map((s) => [s.locationGroup.title, s.clue])).toEqual([
      ["The gate", "Start where you came in"],
      ["The pond", "Ducks live here"],
    ]);
  });

  it("stays a draft, saying what is missing, without a cover", async () => {
    const r = await executeAction(
      db,
      brand,
      { type: "create_hunt", hunt },
      {
        draft: { mapImage: "https://bucket/map.jpg", pictureOf: keyFor("Park walk") },
      },
    );
    expect(r.message).toContain("saved as a draft");
    expect(r.message).toContain("Upload a cover image");
    expect((await db.hunt.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("DRAFT");
  });

  describe("the reward picked on the card", () => {
    // Fixed ids far from the other suites' (they share the database and run alongside).
    const item = (id: number, creatorId: string | null) =>
      db.asset.create({
        data: {
          id,
          name: "Prize",
          code: `PRIZE${id}`,
          issuer: "G",
          mediaType: "IMAGE",
          thumbnail: "t",
          mediaUrl: "m",
          creatorId,
        } as never,
      });
    const withReward = (reward: unknown) =>
      executeAction(
        db,
        brand,
        { type: "create_hunt", hunt },
        {
          draft: {
            coverImage: "https://bucket/cover.jpg",
            mapImage: "https://bucket/map.jpg",
            pictureOf: keyFor("Park walk"),
            reward,
          },
        },
      );

    it("gives fans the brand's store item for finishing", async () => {
      const { id } = await item(9201, BRAND);
      const r = await withReward({ assetId: id, limit: 25 });
      const saved = await db.hunt.findUniqueOrThrow({
        where: { id: r.id },
        select: { rewardGroup: { select: { limit: true, assetId: true } } },
      });
      expect(saved.rewardGroup).toEqual({ limit: 25, assetId: id });
    });

    it("lets as many fans play as the card says, or any number", async () => {
      const draft = {
        coverImage: "https://bucket/cover.jpg",
        mapImage: "https://bucket/map.jpg",
        pictureOf: keyFor("Park walk"),
      };
      const make = (more: object) =>
        executeAction(db, brand, { type: "create_hunt", hunt }, { draft: { ...draft, ...more } });
      const limited = await make({ maxPlayers: 12 });
      const open = await make({});
      const rows = await db.hunt.findMany({
        where: { id: { in: [limited.id!, open.id!] } },
        select: { id: true, maxPlayers: true },
      });
      expect(Object.fromEntries(rows.map((r) => [r.id, r.maxPlayers]))).toEqual({
        [limited.id!]: 12,
        [open.id!]: null,
      });
    });

    it("refuses an item that isn't the brand's", async () => {
      const { id } = await item(9202, null);
      await expect(withReward({ assetId: id, limit: 5 })).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
      });
    });
  });

  it("refuses a name too long for the paper map", async () => {
    await expect(
      executeAction(
        db,
        brand,
        { type: "create_hunt", hunt },
        {
          draft: { title: "A name far too long for the map" },
        },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  describe("changing it from the chat", () => {
    const full = (title: string) => ({
      draft: {
        title,
        coverImage: "https://bucket/cover.jpg",
        mapImage: "https://bucket/map.jpg",
        pictureOf: keyFor(title),
      },
    });
    const make = async (title: string) =>
      (await executeAction(db, brand, { type: "create_hunt", hunt }, full(title))).id!;
    const update = (id: string, changes: object, draft?: object) =>
      executeAction(
        db,
        brand,
        { type: "update_hunt", hunt: { id, title: "x" }, changes },
        draft ? { draft: draft as Record<string, unknown> } : {},
      );
    const clues = async (id: string) =>
      (await db.huntStop.findMany({ where: { huntId: id }, orderBy: { position: "asc" } })).map(
        (s) => s.clue,
      );

    it("changes a clue and the end, and the hunt stays live", async () => {
      const id = await make("Lake hunt");
      const end = new Date(Date.now() + 60 * DAY).toISOString();
      const r = await update(id, { clues: [{ spot: 2, clue: "Swans too" }], endDate: end });
      expect(r.message).toBe("Hunt “Lake hunt” changed.");
      expect(await clues(id)).toEqual(["Where you came in", "Swans too"]);
      const saved = await db.hunt.findUniqueOrThrow({ where: { id } });
      expect(saved.status).toBe("LIVE");
      expect(saved.endDate.toISOString()).toBe(end);
    });

    it("publishes a hunt still in review (from before) once changed", async () => {
      const id = await make("Old review");
      await db.hunt.update({ where: { id }, data: { status: "PENDING" } });
      const r = await update(id, { clues: [{ spot: 2, clue: "Geese" }] });
      expect(r.message).toBe("Hunt “Old review” changed and published.");
      expect((await db.hunt.findUniqueOrThrow({ where: { id } })).status).toBe("LIVE");
    });

    it("takes a new name for a draft, with the map drawn again", async () => {
      // A live hunt keeps its name: it is printed on the paper map fans have.
      const id = await make("Old name");
      await db.hunt.update({ where: { id }, data: { status: "DRAFT" } });
      const r = await update(
        id,
        { title: "New name" },
        { mapImage: "https://bucket/map2.jpg", pictureOf: keyFor("New name") },
      );
      expect(r.message).toBe("Hunt “New name” changed.");
    });

    it("is never another brand's hunt", async () => {
      const id = await make("Mine");
      await expect(
        executeAction(
          db,
          { creatorId: "someoneElse", platformId: "wadzzo" },
          { type: "update_hunt", hunt: { id, title: "x" }, changes: { title: "Theirs" } },
        ),
      ).rejects.toThrow("Hunt not found");
    });

    it("keeps a live hunt's rules, in their words", async () => {
      const id = await make("Live one");
      await db.hunt.update({ where: { id }, data: { status: "LIVE" } });
      await expect(update(id, { title: "Renamed" })).rejects.toThrow(
        "only its clues, description and end date can change",
      );
    });

    it("refuses a spot the hunt doesn't have", async () => {
      const id = await make("Two spots");
      await expect(update(id, { clues: [{ spot: 3, clue: "?" }] })).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
      });
    });
  });
});
