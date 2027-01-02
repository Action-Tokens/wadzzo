import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * An admin's page working as a brand (brand/acting.ts): who may, what it may call, and that the
 * change is the brand's with the admin's name in the Audit log. Real database, like the
 * other `.db.test.ts` files (HUNT_TEST_DATABASE_URL).
 */
const paidByPlatform = vi.fn(async (..._: unknown[]) => ({ assetId: 7, status: "SUCCESS" }));
vi.mock("../server/stellar/creator-items", async (original) => ({
  ...(await original<object>()),
  createItemPaidByPlatform: (...a: unknown[]) => paidByPlatform(...a),
}));

const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;
const run = `act${Date.now()}`;
const [BRAND, OTHER, ADMIN, SMALL_ADMIN, ADMIN_BRAND] = ["b", "o", "a", "s", "ab"].map(
  (x) => `${run}${x}`,
) as [string, string, string, string, string];

describe.skipIf(!local)("an admin's page acting for a brand", async () => {
  if (!local) return;
  vi.stubEnv("SKIP_ENV_VALIDATION", "1");
  const secret = Keypair.random().secret();
  vi.stubEnv("MOTHER_SECRET", secret);
  vi.stubEnv("STORAGE_SECRET", secret);
  for (const k of [
    "PINATA_JWT",
    "SQUARE_ACCESS_TOKEN",
    "SQUARE_ENVIRONMENT",
    "NEXT_PUBLIC_HOME_DOMAIN",
  ])
    vi.stubEnv(k, "test");
  vi.stubEnv("NEXT_PUBLIC_URL", "http://localhost");

  const { db } = await import("@wadzzo/db/server");
  const { appRouter } = await import("../router");
  const { ACTING_PATHS, actingContext } = await import("../acting");

  const caller = async (userId: string | null, creatorId: string, platformId = "wadzzo") => {
    const platform = await db.platform.findUniqueOrThrow({ where: { id: platformId } });
    const session = userId ? { user: { id: userId }, expires: "" } : null;
    const ctx = { db, platform, session, headers: new Headers() };
    return appRouter.createCaller(await actingContext(ctx as never, creatorId));
  };

  beforeAll(async () => {
    await db.platform.createMany({
      data: [
        { id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" },
        { id: "aeSmall", name: "S", isRoot: false, webUrl: "xs", brandUrl: "ys" },
      ],
      skipDuplicates: true,
    });
    await db.user.createMany({
      data: [BRAND, OTHER, ADMIN, SMALL_ADMIN, ADMIN_BRAND].map((id) => ({ id })),
    });
    await db.creator.createMany({
      data: [BRAND, OTHER, ADMIN_BRAND].map((id) => ({
        id,
        name: id,
        storagePub: "s",
        storageSecret: "s",
        aprovalSend: true,
        approved: true,
        platformId: "wadzzo",
      })) as never,
    });
    await db.admin.createMany({
      data: [{ id: ADMIN }, { id: SMALL_ADMIN, platformId: "aeSmall" }, { id: ADMIN_BRAND }],
    });
  });
  beforeEach(() => void paidByPlatform.mockClear());
  afterAll(async () => {
    const ids = [BRAND, OTHER, ADMIN, SMALL_ADMIN, ADMIN_BRAND];
    await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await db.admin.deleteMany({ where: { id: { in: ids } } });
    await db.creator.deleteMany({ where: { id: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });

  it("works as the brand for an admin of its platform", async () => {
    const me = await (await caller(ADMIN, BRAND)).fan.creator.meCreator();
    expect(me?.id).toBe(BRAND);
  });

  it("refuses everyone else, and brands that are admins themselves", async () => {
    for (const [who, brand, platform] of [
      [null, BRAND],
      [OTHER, BRAND],
      [SMALL_ADMIN, BRAND],
      [SMALL_ADMIN, BRAND, "aeSmall"],
      [ADMIN, BRAND, "aeSmall"],
      [ADMIN, ADMIN_BRAND],
      [ADMIN, "nobody"],
    ] as const) {
      const c = await caller(who, brand, platform);
      await expect(c.fan.creator.meCreator(), `${who} for ${brand}`).rejects.toThrow();
    }
  });

  it("can't reach the brand's money, sign-in or admin functions", async () => {
    const c = await caller(ADMIN, BRAND);
    await expect(c.bounty.Bounty.getDeleteXdr({ bountyId: 1, prize: 1 } as never)).rejects.toThrow(
      "Only the brand itself",
    );
    for (const p of ACTING_PATHS)
      expect(p).not.toMatch(
        /admin|xdr|secret|trx|winner|deleteBounty$|createBounty$|\.pay|sendGift|saveKey/i,
      );
  });

  it("lists only functions that exist", () => {
    const known = Object.keys(
      (appRouter as never as { _def: { procedures: object } })._def.procedures,
    );
    expect([...ACTING_PATHS].filter((p) => !known.includes(p))).toEqual([]);
  });

  it("makes the change the brand's, with the admin in the Audit log", async () => {
    const c = await caller(ADMIN, BRAND);
    await c.maps.shape.create({ name: "Star", path: "M0 0L100 0L100 100Z" } as never);
    expect(await db.pinShape.count({ where: { creatorId: BRAND } })).toBe(1);
    const log = await db.auditLog.findFirst({ where: { actorId: ADMIN, entityId: BRAND } });
    expect(log?.action).toBe("brandPage.maps.shape.create");
    // Reading is not a change.
    await c.maps.shape.list();
    expect(await db.auditLog.count({ where: { actorId: ADMIN } })).toBe(1);
  });

  it("has the platform pay for a store item, with nothing to sign", async () => {
    const made = await (
      await caller(ADMIN, BRAND)
    ).fan.item.create({
      name: "Poster",
      code: "POSTER",
      mediaType: "IMAGE",
      mediaUrl: "https://x.test/a.png",
      thumbnail: "https://x.test/a.png",
      price: 1,
      priceUSD: 1,
      limit: 10,
      royaltyPercent: 5,
      mintNow: 0,
      access: "public",
    });
    expect(made).toEqual({ assetId: 7, txId: null, xdr: null });
    const [ctx, , by] = paidByPlatform.mock.calls[0] as [
      { session: { user: { id: string } } },
      unknown,
      { actorId: string },
    ];
    expect(ctx.session.user.id).toBe(BRAND);
    expect(by.actorId).toBe(ADMIN);
  });
});
