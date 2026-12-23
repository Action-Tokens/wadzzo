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
    pictureKey(huntPicture({ title, spots: hunt.spots, map: plainHuntMap(hunt.start, 2) })!);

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

  it("goes to review with the brand's name, clues, cover and the drawn map", async () => {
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
    expect(r.message).toBe("Hunt “Duck hunt” sent for review.");
    const saved = await db.hunt.findUniqueOrThrow({ where: { id: r.id } });
    expect(saved).toMatchObject({ title: "Duck hunt", status: "PENDING", creatorId: BRAND });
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
});
