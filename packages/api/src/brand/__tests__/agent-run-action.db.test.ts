import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Confirming an assistant change (`run_action`) through `agent.confirm`, on a real database
 * (docs/assistant). Runs only when HUNT_TEST_DATABASE_URL names an empty local database with the
 * schema (docs/hunts/README.md, Tests).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));

const PLATFORM = {
  id: "wadzzo",
  name: "Wadzzo",
  isRoot: true,
  active: true,
  brandUrl: "y",
  webUrl: "x",
};
const BRAND = "confirmBrand";
const ADMIN = "confirmAdmin";

describe.skipIf(!local)("confirming an assistant change", async () => {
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
  const { assistantSession } = await import("../assistant/run");

  const as = async (userId: string) =>
    appRouter.createCaller({
      db,
      platform: PLATFORM,
      session: await assistantSession(db, userId),
      headers: new Headers(),
    } as never);

  let layerId = "";
  const propose = async (userId: string, id: string, input: unknown) => {
    const c = await db.agentConversation.create({
      data: { creatorId: BRAND, platformId: "wadzzo", userId, title: "t" },
    });
    const a = await db.agentAction.create({
      data: {
        conversationId: c.id,
        creatorId: BRAND,
        status: "pending",
        type: "run_action",
        payload: { type: "run_action", action: { id, title: "x", danger: false }, input },
      } as never,
    });
    return a.id;
  };
  const rename = (name: string) => ({ id: layerId, name, icon: "Pill", color: "#000000" });
  const layerName = async () => (await db.pinLayer.findUnique({ where: { id: layerId } }))?.name;

  beforeAll(async () => {
    await db.platform.createMany({
      data: [{ id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" }],
      skipDuplicates: true,
    });
    await db.user.createMany({ data: [BRAND, ADMIN].map((id) => ({ id })) });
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
    await db.admin.create({ data: { id: ADMIN } });
    layerId = (
      await db.pinLayer.create({
        data: {
          platformId: "wadzzo",
          creatorId: BRAND,
          name: "Food",
          icon: "Pill",
          color: "#000000",
        },
      })
    ).id;
  });
  afterAll(() => db.$disconnect());

  it("runs it when the brand confirms", async () => {
    const actionId = await propose(BRAND, "maps.layer.update", rename("Drinks"));
    const res = await (await as(BRAND)).agent.confirm({ creatorId: BRAND, actionId });
    expect(res.status).toBe("done");
    expect(res.message).toMatch(/^Done: /);
    expect(await layerName()).toBe("Drinks");
  });

  it("refuses an admin acting for the brand, and changes nothing", async () => {
    const before = await layerName();
    const actionId = await propose(ADMIN, "maps.layer.update", rename("Taken"));
    await expect((await as(ADMIN)).agent.confirm({ creatorId: BRAND, actionId })).rejects.toThrow(
      "Only the brand itself can confirm this.",
    );
    expect(await layerName()).toBe(before);
  });

  it("refuses something no longer on the list", async () => {
    const actionId = await propose(BRAND, "maps.layer.delete", { id: layerId });
    await expect((await as(BRAND)).agent.confirm({ creatorId: BRAND, actionId })).rejects.toThrow(
      "This action isn't available any more.",
    );
    expect(await db.pinLayer.findUnique({ where: { id: layerId } })).not.toBeNull();
  });

  it("refuses a read dressed up as a change", async () => {
    const actionId = await propose(BRAND, "maps.layer.list", { creatorId: BRAND });
    await expect((await as(BRAND)).agent.confirm({ creatorId: BRAND, actionId })).rejects.toThrow(
      "This action isn't available any more.",
    );
  });
});
