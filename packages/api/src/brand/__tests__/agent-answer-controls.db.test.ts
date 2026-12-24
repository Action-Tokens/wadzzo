import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The chat's Stop and Regenerate (docs/assistant, "Stop, Regenerate, Copy") on a real database.
 * Runs only when HUNT_TEST_DATABASE_URL names an empty local database with the schema
 * (docs/hunts/README.md, Tests).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
// No AI keys here: Regenerate's AI use is counted like sending (withAiJob), not tested here.
vi.mock("../server/ai/run-ai", async (orig) => ({
  ...(await orig<object>()),
  withAiJob: async (
    _who: unknown,
    _slot: unknown,
    _op: unknown,
    enqueue: (r: unknown) => unknown,
  ) =>
    enqueue({
      source: "platform",
      provider: "openai",
      model: "m",
      isAdmin: false,
      userId: "u",
      creatorId: null,
    }),
}));

const PLATFORM = {
  id: "wadzzo",
  name: "Wadzzo",
  isRoot: true,
  active: true,
  brandUrl: "y",
  webUrl: "x",
};
const BRAND = "controlsBrand";
const OTHER = "controlsOther";

describe.skipIf(!local)("Stop and Regenerate in the assistant chat", async () => {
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
  const { completeJob, enqueueJob, getJob } = await import("@wadzzo/jobs");

  const as = async (userId: string) =>
    appRouter.createCaller({
      db,
      platform: PLATFORM,
      session: await assistantSession(db, userId),
      headers: new Headers(),
    } as never);

  /** A chat: the brand's message, then (optionally) an answer with a waiting change. */
  const chat = async (answered: boolean) => {
    const c = await db.agentConversation.create({
      data: { creatorId: BRAND, platformId: "wadzzo", userId: BRAND, title: "t" },
    });
    await db.agentMessage.create({
      data: { conversationId: c.id, role: "user", text: "find parks" },
    });
    let actionId: string | null = null;
    let answerId: string | null = null;
    if (answered) {
      const a = await db.agentAction.create({
        data: {
          conversationId: c.id,
          creatorId: BRAND,
          status: "pending",
          type: "run_action",
          payload: {
            type: "run_action",
            action: { id: "x", title: "x", danger: false },
            input: {},
          },
        } as never,
      });
      actionId = a.id;
      const m = await db.agentMessage.create({
        data: {
          conversationId: c.id,
          role: "assistant",
          text: "Got it.",
          blocks: [{ kind: "proposal", id: "p1", actionId: a.id, summary: "s", action: {} }],
        },
      });
      answerId = m.id;
    }
    return { conversationId: c.id, actionId, answerId };
  };
  /** A running answer for a chat. */
  const running = async (conversationId: string) => {
    const job = await enqueueJob(db, {
      type: "agent_run",
      creatorId: BRAND,
      payload: { conversationId },
    });
    await db.job.update({ where: { id: job.id }, data: { status: "RUNNING" } });
    return job;
  };
  const messages = (conversationId: string) =>
    db.agentMessage.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });

  beforeAll(async () => {
    await db.platform.createMany({
      data: [{ id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" }],
      skipDuplicates: true,
    });
    await db.user.createMany({ data: [BRAND, OTHER].map((id) => ({ id })) });
    for (const id of [BRAND, OTHER])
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
  });
  afterAll(() => db.$disconnect());

  it("stop ends a running answer and says Stopped.", async () => {
    const { conversationId } = await chat(false);
    const job = await running(conversationId);
    const res = await (await as(BRAND)).agent.stop({ creatorId: BRAND, jobId: job.id });
    expect(res.stopped).toBe(true);
    expect(res.message).toMatchObject({ role: "assistant", text: "Stopped." });
    expect((await getJob(db, job.id))?.status).toBe("CANCELLED");
    expect((await messages(conversationId)).map((m) => m.text)).toEqual(["find parks", "Stopped."]);
  });

  it("stop on a finished answer changes nothing", async () => {
    const { conversationId } = await chat(false);
    const job = await running(conversationId);
    await completeJob(db, job.id, { messageId: "m" });
    const res = await (await as(BRAND)).agent.stop({ creatorId: BRAND, jobId: job.id });
    expect(res).toEqual({ stopped: false, message: null });
    expect((await getJob(db, job.id))?.status).toBe("SUCCEEDED");
    expect(await messages(conversationId)).toHaveLength(1);
  });

  it("stop refuses another user's job", async () => {
    const { conversationId } = await chat(false);
    const job = await running(conversationId);
    await expect(
      (await as(OTHER)).agent.stop({ creatorId: BRAND, jobId: job.id }),
    ).rejects.toThrow();
    await expect((await as(OTHER)).agent.stop({ jobId: job.id })).rejects.toThrow(/not found/i);
    expect((await getJob(db, job.id))?.status).toBe("RUNNING");
    await completeJob(db, job.id, null);
  });

  it("regenerate replaces the newest answer and cancels its waiting change", async () => {
    const { conversationId, actionId, answerId } = await chat(true);
    const res = await (
      await as(BRAND)
    ).agent.regenerate({ creatorId: BRAND, conversationId, messageId: answerId ?? "none" });
    expect(res.removedMessageId).toBe(answerId);
    const left = await messages(conversationId);
    expect(left.map((m) => m.text)).toEqual(["find parks"]);
    expect((await db.agentAction.findUnique({ where: { id: actionId! } }))?.status).toBe(
      "cancelled",
    );
    const job = await getJob(db, res.jobId);
    expect(job).toMatchObject({ type: "agent_run", status: "QUEUED", creatorId: BRAND });
    expect(job?.payload).toMatchObject({ conversationId, creatorId: BRAND });
    await completeJob(db, res.jobId, null);
  });

  it("regenerate refuses when the answer shown isn't the newest any more (another tab)", async () => {
    const { conversationId, answerId } = await chat(true);
    await db.agentMessage.create({ data: { conversationId, role: "user", text: "more" } });
    const later = await db.agentMessage.create({
      data: { conversationId, role: "assistant", text: "Newer answer" },
    });
    await expect(
      (await as(BRAND)).agent.regenerate({
        creatorId: BRAND,
        conversationId,
        messageId: answerId!,
      }),
    ).rejects.toThrow(/chat has changed/i);
    expect(await db.agentMessage.findUnique({ where: { id: later.id } })).not.toBeNull();
  });

  it("regenerate refuses an answer whose change was already confirmed", async () => {
    const { conversationId, actionId, answerId } = await chat(true);
    await db.agentAction.update({ where: { id: actionId! }, data: { status: "done" } });
    await expect(
      (await as(BRAND)).agent.regenerate({
        creatorId: BRAND,
        conversationId,
        messageId: answerId!,
      }),
    ).rejects.toThrow(/already confirmed/i);
    expect(await db.agentMessage.findUnique({ where: { id: answerId! } })).not.toBeNull();
  });

  it("regenerate waits while an answer is running", async () => {
    const { conversationId, answerId } = await chat(true);
    const job = await running(conversationId);
    await expect(
      (await as(BRAND)).agent.regenerate({
        creatorId: BRAND,
        conversationId,
        messageId: answerId ?? "none",
      }),
    ).rejects.toThrow(/wait for the answer/i);
    expect(await db.agentMessage.findUnique({ where: { id: answerId! } })).not.toBeNull();
    await completeJob(db, job.id, null);
  });

  it("regenerate refuses when the newest message is the brand's", async () => {
    const { conversationId } = await chat(false);
    await expect(
      (await as(BRAND)).agent.regenerate({ creatorId: BRAND, conversationId, messageId: "none" }),
    ).rejects.toThrow(/no answer to ask again/i);
    expect(await messages(conversationId)).toHaveLength(1);
  });
});
