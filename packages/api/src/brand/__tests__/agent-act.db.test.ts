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
vi.mock("@wadzzo/storage", async (actual) => ({
  ...(await actual<typeof import("@wadzzo/storage")>()),
  isOwnS3Url: (u: string) => u.startsWith("https://bucket/"),
}));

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
    // An admin of another (non-root) platform: never acts for a Wadzzo brand.
    await db.user.create({ data: { id: "actOtherAdmin" } });
    await db.admin.create({ data: { id: "actOtherAdmin", platformId: "other" } });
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
    await make("otherAdmin", "actOtherAdmin", "wadzzo", "RUNNING");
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

  it("serves an admin acting for the brand, as the brand", async () => {
    // No brand named: the session's own. Run as the admin it would list the admin's (none).
    const res = await call({ jobId: jobs.admin, op: "run", id: "maps.layer.list", input: {} });
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).toContain("Food");
  });

  it("never serves an admin of another platform", async () => {
    expect((await call({ jobId: jobs.otherAdmin, op: "find", what: "store" })).status).toBe(403);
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

  it("never keeps a made-up picture inside a template", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "maps.template.create",
      input: {
        name: "Cafe",
        formType: "PIN",
        data: { title: "Cafe", image: "https://placehold.co/400.png", url: "https://cafe.example" },
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { input: { data: Record<string, unknown> } };
    expect(body.input.data).toEqual({ title: "Cafe", url: "https://cafe.example" });
  });

  it("a rename keeps the brand's bio (the card starts from what's there)", async () => {
    await db.creator.update({ where: { id: "actBrand" }, data: { bio: "Old bio" } });
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "fan.creator.updateCreatorProfile",
      input: { name: "New name", description: null },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { input: unknown }).input).toEqual({
      name: "New name",
      description: "Old bio",
    });
  });

  it("takes dates as text, as the AI and the card send them", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "qr.createQRItem",
      input: {
        title: "Shelf code",
        descriptions: [{ title: "About", content: "Scan me", order: 1 }],
        modelUrl: "https://bucket/model.glb",
        startDate: "2027-01-01T00:00:00.000Z",
        endDate: "2027-02-01T00:00:00.000Z",
      },
    });
    expect(await res.json()).not.toHaveProperty("error");
    expect(res.status).toBe(200);
  });

  it("lists the brand's own posts, never another brand's", async () => {
    await db.post.create({
      data: { creatorId: "actBrand", heading: "Holiday hours", content: "Open late" },
    });
    await db.user.create({ data: { id: "actOther" } });
    await db.creator.create({
      data: {
        id: "actOther",
        name: "B",
        storagePub: "s",
        storageSecret: "s",
        aprovalSend: true,
        approved: true,
        platformId: "wadzzo",
      } as never,
    });
    await db.post.create({ data: { creatorId: "actOther", heading: "Not yours", content: "x" } });
    const res = await call({ jobId: jobs.ok, op: "run", id: "fan.post.myPosts", input: {} });
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).toContain("Holiday hours");
    expect(text).not.toContain("Not yours");
  });

  it("checks a change but doesn't make it", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "maps.layer.update",
      input: { id: layerId, name: "Drinks", icon: "Pill", color: "#000000" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      change: { id: string; title: string; danger: boolean };
      fields: { key: string; kind: string }[];
    };
    expect(body.change).toMatchObject({ id: "maps.layer.update", danger: false });
    // The card's boxes: the name is editable, the layer's id is not shown.
    expect(body.fields).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: "name", kind: "text" })]),
    );
    expect(body.fields.map((f) => f.key)).not.toContain("id");
    expect(body.change.title.length).toBeGreaterThan(3);
    expect((await db.pinLayer.findUnique({ where: { id: layerId } }))?.name).toBe("Food");
  });

  it("never keeps a picture the AI made up: the person uploads it on the card", async () => {
    const item = {
      assetId: 1,
      name: "Cap",
      description: "",
      price: 0,
      priceUSD: 5,
      limit: null,
      royaltyPercent: 0,
    };
    for (const thumbnail of ["https://placehold.co/400x400/png", undefined]) {
      const res = await call({
        jobId: jobs.ok,
        op: "run",
        id: "fan.item.update",
        input: { ...item, ...(thumbnail && { thumbnail }) },
      });
      expect(res.status, String(thumbnail)).toBe(200);
      const body = (await res.json()) as { input: Record<string, unknown> };
      expect(body.input).toMatchObject({ name: "Cap" });
      expect(body.input).not.toHaveProperty("thumbnail");
    }
  });

  it("empties a made-up picture that is the whole input (a cover picture)", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "fan.creator.changeCreatorCoverPicture",
      input: "https://placehold.co/1200x400/png",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toHaveProperty("input", null);
  });

  it("keeps a picture already uploaded to our storage", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "fan.item.update",
      input: {
        assetId: 1,
        name: "Cap",
        description: "",
        thumbnail: "https://bucket/cap.png",
        price: 0,
        priceUSD: 5,
        limit: null,
        royaltyPercent: 0,
      },
    });
    expect(((await res.json()) as { input: { thumbnail: string } }).input.thumbnail).toBe(
      "https://bucket/cap.png",
    );
  });

  it("says what's wrong with a bad input the chat can't ask about", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "maps.layer.update",
      input: { id: 42, name: "Drinks" },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/id/i);
  });

  it("leaves empty boxes to the chat's questions", async () => {
    const res = await call({
      jobId: jobs.ok,
      op: "run",
      id: "maps.layer.update",
      input: { id: layerId },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { input: unknown }).input).toEqual({ id: layerId });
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
