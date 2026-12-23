import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * `POST /api/agent/act`: the task server's private doorway to the brand's own portal functions
 * (docs/assistant). Runs only when HUNT_TEST_DATABASE_URL names an empty local database with the
 * schema (docs/hunts/README.md, Tests).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));

const SECRET = "s".repeat(40);
const PLATFORM = {
  id: "wadzzo",
  name: "Wadzzo",
  isRoot: true,
  active: true,
  brandUrl: "y",
  webUrl: "x",
};

describe.skipIf(!local)("the assistant's private doorway", async () => {
  if (!local) return;
  vi.stubEnv("SKIP_ENV_VALIDATION", "1");
  vi.stubEnv("AGENT_ACTION_SECRET", SECRET);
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
  const { agentAct } = await import("../rest/agent-act");

  const jobs: Record<string, string> = {};
  let layerId = "";

  const call = (body: unknown, secret = SECRET) =>
    agentAct(
      new Request("http://x/api/agent/act", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      PLATFORM as never,
    );

  beforeAll(async () => {
    await db.platform.createMany({
      data: [
        { id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" },
        { id: "other", name: "O", isRoot: false, webUrl: "x2", brandUrl: "y2" },
      ],
      skipDuplicates: true,
    });
    await db.user.createMany({ data: ["actBrand", "actAdmin"].map((id) => ({ id })) });
    await db.creator.create({
      data: {
        id: "actBrand",
        name: "A",
        storagePub: "s",
        storageSecret: "s",
        aprovalSend: true,
        approved: true,
        platformId: "wadzzo",
      } as never,
    });
    await db.admin.create({ data: { id: "actAdmin" } });
    layerId = (
      await db.pinLayer.create({
        data: {
          platformId: "wadzzo",
          creatorId: "actBrand",
          name: "Food",
          icon: "Pill",
          color: "#000000",
        },
      })
    ).id;
    const make = async (key: string, userId: string, platformId: string, status: string) => {
      const c = await db.agentConversation.create({
        data: { creatorId: "actBrand", platformId, userId, title: key },
      });
      const job = await db.job.create({
        data: {
          type: "agent_run",
          status,
          creatorId: "actBrand",
          payload: { conversationId: c.id, creatorId: "actBrand", platformId },
        },
      });
      jobs[key] = job.id;
    };
    await make("ok", "actBrand", "wadzzo", "RUNNING");
    await make("done", "actBrand", "wadzzo", "SUCCEEDED");
    await make("otherPlatform", "actBrand", "other", "RUNNING");
    await make("admin", "actAdmin", "wadzzo", "RUNNING");
  });
  afterAll(() => db.$disconnect());

  it("needs the secret", async () => {
    expect((await call({ jobId: jobs.ok, op: "find", what: "store" }, "x".repeat(40))).status).toBe(
      401,
    );
  });

  it("is closed when no secret is set up", async () => {
    vi.stubEnv("AGENT_ACTION_SECRET", "");
    expect((await call({ jobId: jobs.ok, op: "find", what: "store" })).status).toBe(503);
    vi.stubEnv("AGENT_ACTION_SECRET", SECRET);
  });

  it("only serves a running chat", async () => {
    expect((await call({ jobId: jobs.done, op: "find", what: "store" })).status).toBe(403);
    expect((await call({ jobId: "nope", op: "find", what: "store" })).status).toBe(403);
  });

  it("only serves this app's platform", async () => {
    expect((await call({ jobId: jobs.otherPlatform, op: "find", what: "store" })).status).toBe(403);
  });

  it("never serves an admin's chat", async () => {
    expect((await call({ jobId: jobs.admin, op: "find", what: "store" })).status).toBe(403);
  });

  it("finds the brand's functions by plain words", async () => {
    const res = await call({ jobId: jobs.ok, op: "find", what: "store items" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { actions: { id: string; kind: string }[] };
    expect(body.actions[0]?.id).toBe("fan.asset.myAssets");
  });

  it("gives a function's input shape", async () => {
    const res = await call({ jobId: jobs.ok, op: "shape", id: "maps.layer.update" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { input: { properties?: Record<string, unknown> } };
    expect(Object.keys(body.input.properties ?? {})).toEqual(
      expect.arrayContaining(["id", "name", "icon", "color"]),
    );
  });

  it("runs a read", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "maps.layer.list",
      input: { creatorId: "actBrand" },
    });
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain("Food");
  });

  it("checks a change but doesn't make it", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "maps.layer.update",
      input: { id: layerId, name: "Drinks", icon: "Pill", color: "#000000" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { change: { id: string; title: string; danger: boolean } };
    expect(body.change).toMatchObject({ id: "maps.layer.update", danger: false });
    expect(body.change.title.length).toBeGreaterThan(3);
    expect((await db.pinLayer.findUnique({ where: { id: layerId } }))?.name).toBe("Food");
  });

  it("says what's wrong with a bad input", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "maps.layer.update",
      input: { id: layerId },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/name|icon/i);
  });

  it("refuses a function that isn't listed", async () => {
    expect(
      (await call({ jobId: jobs.ok, op: "run", id: "admin.user.list", input: {} })).status,
    ).toBe(404);
  });

  it("refuses a malformed request", async () => {
    expect((await call({ jobId: jobs.ok, op: "dance" })).status).toBe(400);
  });
});
