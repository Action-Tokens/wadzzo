import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A wallet change from the assistant (docs/assistant): the card runs it in the browser, where the
 * wallet signs, then reports back with `agent.finishInBrowser`. On a real database; runs only when
 * HUNT_TEST_DATABASE_URL names an empty local database with the schema (docs/hunts/README.md).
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
const A = "walletBrandA";
const B = "walletBrandB";
const ADMIN = "walletAdmin";

describe.skipIf(!local)("finishing a wallet change in the browser", async () => {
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

  const ITEM = { name: "Test cap", price: 5 };
  const propose = async (brand: string, id: string, wallet: boolean) => {
    const c = await db.agentConversation.create({
      data: { creatorId: brand, platformId: "wadzzo", userId: brand, title: "t" },
    });
    const a = await db.agentAction.create({
      data: {
        conversationId: c.id,
        creatorId: brand,
        status: "pending",
        type: "run_action",
        payload: {
          type: "run_action",
          action: { id, title: "x", danger: false, wallet },
          input: ITEM,
        },
      } as never,
    });
    return a.id;
  };
  const status = async (id: string) => (await db.agentAction.findUnique({ where: { id } }))?.status;

  beforeAll(async () => {
    await db.platform.createMany({
      data: [{ id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" }],
      skipDuplicates: true,
    });
    await db.user.createMany({ data: [A, B, ADMIN].map((id) => ({ id })) });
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
    await db.admin.create({ data: { id: ADMIN } });
  });
  afterAll(() => db.$disconnect());

  it("records it done, with what the browser said, for the brand itself", async () => {
    const actionId = await propose(A, "fan.item.create", true);
    const res = await (
      await as(A)
    ).agent.finishInBrowser({
      creatorId: A,
      actionId,
      ok: true,
      message: "Test cap is in your store.",
      id: "7",
    });
    expect(res).toMatchObject({ status: "done", message: "Test cap is in your store." });
    const row = await db.agentAction.findUnique({ where: { id: actionId } });
    expect(row?.status).toBe("done");
    expect(row?.result).toMatchObject({ message: "Test cap is in your store.", id: "7" });
  });

  it("keeps the card open when the wallet step didn't happen", async () => {
    const actionId = await propose(A, "fan.item.create", true);
    await (
      await as(A)
    ).agent.finishInBrowser({ creatorId: A, actionId, ok: false, message: "Not signed." });
    expect(await status(actionId)).toBe("pending");
  });

  it("refuses another brand finishing it", async () => {
    const actionId = await propose(A, "fan.item.create", true);
    await expect(
      (await as(B)).agent.finishInBrowser({ creatorId: B, actionId, ok: true, message: "done" }),
    ).rejects.toThrow(/not found/i);
    expect(await status(actionId)).toBe("pending");
  });

  it("refuses an admin acting for the brand", async () => {
    const actionId = await propose(A, "fan.item.create", true);
    await expect(
      (await as(ADMIN)).agent.finishInBrowser({
        creatorId: A,
        actionId,
        ok: true,
        message: "done",
      }),
    ).rejects.toThrow();
    expect(await status(actionId)).toBe("pending");
  });

  it("refuses a change the server runs itself (no wallet step)", async () => {
    const actionId = await propose(A, "maps.layer.update", false);
    await expect(
      (await as(A)).agent.finishInBrowser({ creatorId: A, actionId, ok: true, message: "done" }),
    ).rejects.toThrow(/wallet/i);
    expect(await status(actionId)).toBe("pending");
  });

  it("refuses a proposal that only claims to need the wallet", async () => {
    const actionId = await propose(A, "maps.layer.update", true);
    await expect(
      (await as(A)).agent.finishInBrowser({ creatorId: A, actionId, ok: true, message: "done" }),
    ).rejects.toThrow(/wallet/i);
  });

  it("refuses one already finished", async () => {
    const actionId = await propose(A, "fan.item.create", true);
    const caller = await as(A);
    await caller.agent.finishInBrowser({ creatorId: A, actionId, ok: true, message: "done" });
    await expect(
      caller.agent.finishInBrowser({ creatorId: A, actionId, ok: true, message: "again" }),
    ).rejects.toThrow(/already/i);
  });

  it("never runs a wallet change on the server when confirmed", async () => {
    const actionId = await propose(A, "fan.item.create", true);
    await expect((await as(A)).agent.confirm({ creatorId: A, actionId })).rejects.toThrow(
      /wallet/i,
    );
    expect(await status(actionId)).toBe("pending");
  });
});
