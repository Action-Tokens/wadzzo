import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * An admin acting for a brand in the assistant (docs/assistant, "Admins acting for a brand"):
 * the brand's portal functions run as the brand, never as the admin, only for admins of the
 * brand's platform, and every change lands in the Audit Log. Real database, like the other
 * `.db.test.ts` files (HUNT_TEST_DATABASE_URL).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
// Stellar isn't reached here: item-paid-by-platform.db.test covers the transaction itself.
const paidByPlatform = vi.fn(async (..._: unknown[]) => ({ assetId: 1, status: "SUCCESS" }));
vi.mock("../server/stellar/creator-items", async (original) => ({
  ...(await original<object>()),
  createItemPaidByPlatform: (...a: unknown[]) => paidByPlatform(...a),
}));

const PLATFORM = { id: "wadzzo", name: "Wadzzo", isRoot: true, active: true };
const BRAND = "aeBrand";
/** A root admin who also has a brand of their own: a run as the admin would change theirs. */
const ADMIN = "aeAdmin";
/** An admin of a smaller platform: never acts for a Wadzzo brand. */
const OTHER_ADMIN = "aeOtherAdmin";
/** A brand account that is itself an admin: never run as (it carries admin powers). */
const ADMIN_BRAND = "aeAdminBrand";

describe.skipIf(!local)("an admin acting for a brand in the assistant", async () => {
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
  const { appRouter } = await import("../router");
  const { assistantSession, mayUseEngine } = await import("../assistant/run");

  const as = async (userId: string) =>
    appRouter.createCaller({
      db,
      platform: PLATFORM,
      session: await assistantSession(db, userId),
      headers: new Headers(),
    } as never);

  const propose = async (userId: string, creatorId: string, id: string, input: unknown) => {
    const c = await db.agentConversation.create({
      data: { creatorId, platformId: "wadzzo", userId, title: "t" },
    });
    const a = await db.agentAction.create({
      data: {
        conversationId: c.id,
        creatorId,
        status: "pending",
        type: "run_action",
        payload: { type: "run_action", action: { id, title: "x", danger: false }, input },
      } as never,
    });
    return a.id;
  };
  const cover = async (id: string) =>
    (await db.creator.findUnique({ where: { id }, select: { coverUrl: true } }))?.coverUrl;
  const brand = (id: string, platformId = "wadzzo") => ({
    id,
    name: id,
    storagePub: "s",
    storageSecret: "s",
    aprovalSend: true,
    approved: true,
    platformId,
  });

  beforeAll(async () => {
    await db.platform.createMany({
      data: [
        { id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" },
        { id: "aeSmall", name: "S", isRoot: false, webUrl: "xs", brandUrl: "ys" },
      ],
      skipDuplicates: true,
    });
    await db.user.createMany({
      data: [BRAND, ADMIN, OTHER_ADMIN, ADMIN_BRAND].map((id) => ({ id })),
    });
    await db.creator.createMany({
      data: [brand(BRAND), brand(ADMIN), brand(ADMIN_BRAND)] as never,
    });
    await db.admin.createMany({
      data: [{ id: ADMIN }, { id: OTHER_ADMIN, platformId: "aeSmall" }, { id: ADMIN_BRAND }],
    });
  });
  afterAll(() => db.$disconnect());

  it("lets the brand and an admin of its platform use its functions, nobody else", async () => {
    expect(await mayUseEngine(db, { userId: BRAND, creatorId: BRAND })).toBe(true);
    expect(await mayUseEngine(db, { userId: ADMIN, creatorId: BRAND })).toBe(true);
    expect(await mayUseEngine(db, { userId: OTHER_ADMIN, creatorId: BRAND })).toBe(false);
    expect(await mayUseEngine(db, { userId: BRAND, creatorId: ADMIN_BRAND })).toBe(false);
    // An admin's own brand, or a brand that is an admin: running as it would carry admin powers.
    expect(await mayUseEngine(db, { userId: ADMIN, creatorId: ADMIN })).toBe(false);
    expect(await mayUseEngine(db, { userId: ADMIN, creatorId: ADMIN_BRAND })).toBe(false);
  });

  it("runs a confirmed change as the brand, never as the admin", async () => {
    const actionId = await propose(
      ADMIN,
      BRAND,
      "fan.creator.changeCreatorCoverPicture",
      "https://bucket/brand-cover.png",
    );
    const res = await (await as(ADMIN)).agent.confirm({ creatorId: BRAND, actionId });
    expect(res.status).toBe("done");
    expect(await cover(BRAND)).toBe("https://bucket/brand-cover.png");
    expect(await cover(ADMIN)).toBeNull();
  });

  it("writes the change to the Audit Log with the admin's name", async () => {
    const actionId = await propose(
      ADMIN,
      BRAND,
      "fan.creator.changeCreatorCoverPicture",
      "https://bucket/logged.png",
    );
    await (await as(ADMIN)).agent.confirm({ creatorId: BRAND, actionId });
    const rows = await db.auditLog.findMany({ where: { entityId: BRAND, actorId: ADMIN } });
    expect(rows.map((r) => r.action)).toContain("assistant.fan.creator.changeCreatorCoverPicture");
    expect(rows.find((r) => (r.meta as { actionId?: string })?.actionId === actionId)).toBeTruthy();
  });

  it("logs nothing when the brand confirms its own change", async () => {
    const before = await db.auditLog.count({ where: { entityId: BRAND, actorId: BRAND } });
    const actionId = await propose(
      BRAND,
      BRAND,
      "fan.creator.changeCreatorCoverPicture",
      "https://bucket/own.png",
    );
    await (await as(BRAND)).agent.confirm({ creatorId: BRAND, actionId });
    expect(await db.auditLog.count({ where: { entityId: BRAND, actorId: BRAND } })).toBe(before);
  });

  const ITEM = {
    name: "Prize",
    description: "",
    code: "PRIZE",
    mediaType: "IMAGE",
    mediaUrl: "https://bucket/p.png",
    thumbnail: "https://bucket/p.png",
    price: 0,
    priceUSD: 0,
    limit: 10,
    royaltyPercent: 0,
    mintNow: 0,
    access: "public",
  };
  const walletItem = async (userId: string) => {
    const c = await db.agentConversation.create({
      data: { creatorId: BRAND, platformId: "wadzzo", userId, title: "t" },
    });
    return (
      await db.agentAction.create({
        data: {
          conversationId: c.id,
          creatorId: BRAND,
          status: "pending",
          type: "run_action",
          payload: {
            type: "run_action",
            action: { id: "fan.item.create", title: "x", danger: false, wallet: true },
            input: ITEM,
          },
        } as never,
      })
    ).id;
  };

  it("makes a new store item for the brand with the platform paying, when an admin confirms", async () => {
    paidByPlatform.mockClear();
    const actionId = await walletItem(ADMIN);
    const res = await (await as(ADMIN)).agent.confirm({ creatorId: BRAND, actionId });
    expect(res.status).toBe("done");
    expect(paidByPlatform).toHaveBeenCalledTimes(1);
    const [ctx, input, by] = paidByPlatform.mock.calls[0] as [
      { session: { user: { id: string } } },
      { code: string; privacy: string },
      { actorId: string },
    ];
    expect(ctx.session.user.id).toBe(BRAND);
    expect(input).toMatchObject({ code: "PRIZE", privacy: "PUBLIC" });
    expect(by.actorId).toBe(ADMIN);
  });

  it("still sends the brand's own new store item to its wallet", async () => {
    paidByPlatform.mockClear();
    const actionId = await walletItem(BRAND);
    await expect((await as(BRAND)).agent.confirm({ creatorId: BRAND, actionId })).rejects.toThrow(
      /wallet/i,
    );
    expect(paidByPlatform).not.toHaveBeenCalled();
  });

  it("lists the brand's own items as hunt rewards for an admin of its platform only", async () => {
    await db.asset.create({
      data: {
        id: 60001,
        name: "Brand prize",
        code: "BPRIZE",
        issuer: "G-admin-engine",
        mediaType: "IMAGE",
        thumbnail: "t",
        mediaUrl: "m",
        creatorId: BRAND,
        limit: 7,
      } as never,
    });
    const forAdmin = await (await as(ADMIN)).maps.hunt.rewardItems({ creatorId: BRAND });
    expect(forAdmin.map((a) => a.code)).toEqual(["BPRIZE"]);
    expect(forAdmin[0]).toMatchObject({ id: 60001, limit: 7, thumbnail: "t" });
    // The admin's own (none here), not the brand's, without a brand named.
    expect(await (await as(ADMIN)).maps.hunt.rewardItems()).toEqual([]);
    expect((await (await as(BRAND)).maps.hunt.rewardItems()).map((a) => a.code)).toEqual([
      "BPRIZE",
    ]);
    await expect(
      (await as(OTHER_ADMIN)).maps.hunt.rewardItems({ creatorId: BRAND }),
    ).rejects.toThrow();
  });

  it("makes a hunt's new reward item for the brand, the platform paying, for its admin only", async () => {
    paidByPlatform.mockClear();
    await (await as(ADMIN)).maps.hunt.createRewardItem({ creatorId: BRAND, item: ITEM });
    expect(paidByPlatform).toHaveBeenCalledTimes(1);
    const [ctx, , by] = paidByPlatform.mock.calls[0] as [
      { session: { user: { id: string } } },
      unknown,
      { actorId: string },
    ];
    expect(ctx.session.user.id).toBe(BRAND);
    expect(by.actorId).toBe(ADMIN);
    // The brand makes its own with its wallet; another platform's admin can't.
    await expect(
      (await as(BRAND)).maps.hunt.createRewardItem({ creatorId: BRAND, item: ITEM }),
    ).rejects.toThrow();
    await expect(
      (await as(OTHER_ADMIN)).maps.hunt.createRewardItem({ creatorId: BRAND, item: ITEM }),
    ).rejects.toThrow();
    expect(paidByPlatform).toHaveBeenCalledTimes(1);
  });

  it("refuses to run as a brand that is itself an admin, and changes nothing", async () => {
    const actionId = await propose(
      ADMIN,
      ADMIN_BRAND,
      "fan.creator.changeCreatorCoverPicture",
      "https://bucket/nope.png",
    );
    await expect(
      (await as(ADMIN)).agent.confirm({ creatorId: ADMIN_BRAND, actionId }),
    ).rejects.toThrow(/brand itself|admin/i);
    expect(await cover(ADMIN_BRAND)).toBeNull();
  });
});
