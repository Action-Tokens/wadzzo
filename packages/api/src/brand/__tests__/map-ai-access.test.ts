import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The real custom map router and access rules for the editor's "Ask AI", against a stand-in
// database and job queue.
vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

const queue = { enqueue: vi.fn(), poll: vi.fn() };
vi.mock("../lib/jobs", () => ({ jobQueue: () => queue }));
// The AI route (brand key or free use) is decided in @wadzzo/ai; here it just queues.
const withAiJob = vi.fn(
  async (
    _who: { userId: string },
    _slot: string,
    _operation: string,
    enqueue: (route: undefined) => Promise<unknown>,
  ) => enqueue(undefined),
);
vi.mock("../server/ai/run-ai", () => ({ withAiJob }));

const SITE = { id: "clintoncounty", name: "Clinton County", isRoot: false };
const MAPS: Record<string, { id: string; platformId: string; creatorId: string | null }> = {
  own: { id: "own", platformId: "clintoncounty", creatorId: "BRAND" },
  other: { id: "other", platformId: "clintoncounty", creatorId: "OTHER_BRAND" },
};

type PlanJob = {
  type: string;
  creatorId: string;
  status: string;
  payload: Record<string, unknown>;
  createdAt: Date;
};
const JOBS: Record<string, PlanJob> = {};
/** planJobIds some edit job already ran. */
const USED = new Set<string>();

function ctxFor(callerId: string) {
  const db = {
    job: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => JOBS[where.id] ?? null),
      findFirst: vi.fn(async ({ where }: { where: { payload: { equals: string } } }) =>
        USED.has(where.payload.equals) ? { id: "edit-job" } : null,
      ),
    },
    customMap: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => MAPS[where.id] ?? null),
    },
    admin: { findUnique: vi.fn(async () => null) },
    creator: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        platformId: "clintoncounty",
        aprovalSend: true,
        approved: true,
        name: where.id,
        profileUrl: null,
      })),
    },
  };
  return { session: { user: { id: callerId } }, platform: SITE, db };
}

type Proc = (input: unknown) => Promise<Record<string, unknown>>;
type Caller = { aiEdit: Proc; aiPoll: Proc; aiPlan: Proc; aiLook: Proc };
let caller: (ctx: ReturnType<typeof ctxFor>) => Caller;

beforeAll(async () => {
  const { createCallerFactory } = await import("../trpc");
  const { customMapRouter } = await import("../routers/maps/custom-map");
  const factory = createCallerFactory(customMapRouter);
  caller = (ctx) => factory(ctx as never) as unknown as Caller;
});

beforeEach(() => {
  queue.enqueue.mockReset().mockResolvedValue({ jobId: "job-1" });
  queue.poll.mockReset();
  withAiJob.mockClear();
  for (const k of Object.keys(JOBS)) delete JOBS[k];
  USED.clear();
});

describe("Ask AI (maps.custom.aiEdit / aiPoll)", () => {
  it("queues a map_style job for the asker on a map they can edit, counting their quota", async () => {
    await expect(
      caller(ctxFor("BRAND")).aiEdit({ id: "own", theme: "dark", prompt: "make water navy" }),
    ).resolves.toEqual({ jobId: "job-1" });
    expect(withAiJob).toHaveBeenCalledWith(
      { userId: "BRAND", creatorId: "BRAND", mapId: "own" },
      "map",
      "map.edit",
      expect.any(Function),
    );
    expect(queue.enqueue).toHaveBeenCalledWith(
      "map_style",
      "BRAND",
      { mapId: "own", theme: "dark", prompt: "make water navy" },
      1,
    );
  });

  it("refuses another brand's map without revealing it", async () => {
    await expect(
      caller(ctxFor("BRAND")).aiEdit({ id: "other", theme: "light", prompt: "x" }),
    ).rejects.toMatchObject({ message: "Map not found" });
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it("returns a finished run's edits to the person who asked", async () => {
    const result = { summary: "Navy water", edits: [], skipped: [] };
    queue.poll.mockResolvedValue({
      jobId: "job-1",
      type: "map_style",
      creatorId: "BRAND",
      status: "completed",
      result,
      progress: 100,
      steps: [],
    });
    await expect(caller(ctxFor("BRAND")).aiPoll({ jobId: "job-1" })).resolves.toMatchObject({
      status: "completed",
      result,
    });
  });

  it("hides other people's jobs and other kinds of job", async () => {
    queue.poll.mockResolvedValue({
      jobId: "job-1",
      type: "map_style",
      creatorId: "SOMEONE_ELSE",
      status: "completed",
      result: {},
      progress: 100,
    });
    await expect(caller(ctxFor("BRAND")).aiPoll({ jobId: "job-1" })).rejects.toMatchObject({
      message: "Job not found",
    });
    queue.poll.mockResolvedValue({
      jobId: "job-2",
      type: "agent_run",
      creatorId: "BRAND",
      status: "completed",
      result: {},
      progress: 100,
    });
    await expect(caller(ctxFor("BRAND")).aiPoll({ jobId: "job-2" })).rejects.toMatchObject({
      message: "Job not found",
    });
  });
});

describe("Ask AI plans (maps.custom.aiPlan / aiEdit with a plan)", () => {
  const plan = {
    summary: "A night look",
    parts: [
      { id: "p1", title: "Water", instruction: "navy water", groups: ["Water"] },
      { id: "p2", title: "Roads", instruction: "muted roads", groups: ["Major roads"] },
    ],
  };
  const planJob = (over: Partial<PlanJob> = {}): PlanJob => ({
    type: "map_style",
    creatorId: "BRAND",
    status: "SUCCEEDED",
    payload: { mapId: "own", theme: "light", prompt: "night look", mode: "plan" },
    createdAt: new Date(),
    ...over,
  });

  it("queues a planning job, counting the quota", async () => {
    await caller(ctxFor("BRAND")).aiPlan({ id: "own", theme: "light", prompt: "night look" });
    expect(withAiJob).toHaveBeenCalledTimes(1);
    expect(queue.enqueue).toHaveBeenCalledWith(
      "map_style",
      "BRAND",
      { mapId: "own", theme: "light", prompt: "night look", mode: "plan" },
      1,
    );
  });

  it("passes the conversation so far to the planner, for follow-ups", async () => {
    const history = [{ prompt: "night look", summary: "Dark navy water and dim roads." }];
    await caller(ctxFor("BRAND")).aiPlan({
      id: "own",
      theme: "light",
      prompt: "a bit darker",
      history,
    });
    expect(queue.enqueue).toHaveBeenCalledWith(
      "map_style",
      "BRAND",
      { mapId: "own", theme: "light", prompt: "a bit darker", mode: "plan", history },
      1,
    );
  });

  it("passes the palette and the chosen part of the map, leaving out empty ones", async () => {
    await caller(ctxFor("BRAND")).aiPlan({
      id: "own",
      theme: "light",
      prompt: "calm",
      palette: ["#0b1f3a", "#F2E8D5"],
      scope: ["Water"],
      history: [],
    });
    expect(queue.enqueue).toHaveBeenCalledWith(
      "map_style",
      "BRAND",
      {
        mapId: "own",
        theme: "light",
        prompt: "calm",
        mode: "plan",
        palette: ["#0b1f3a", "#F2E8D5"],
        scope: ["Water"],
      },
      1,
    );
    expect(queue.enqueue.mock.calls[0]![2]).not.toHaveProperty("history");
  });

  it("refuses a palette colour that isn't hex", async () => {
    await expect(
      caller(ctxFor("BRAND")).aiPlan({ id: "own", theme: "light", prompt: "x", palette: ["red"] }),
    ).rejects.toThrow();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it("refuses an over-long conversation", async () => {
    const turn = { prompt: "p", summary: "s" };
    await expect(
      caller(ctxFor("BRAND")).aiPlan({
        id: "own",
        theme: "light",
        prompt: "x",
        history: [turn, turn, turn, turn, turn],
      }),
    ).rejects.toThrow();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it("runs the person's own plan without another generation, with the planned request", async () => {
    JOBS["plan-1"] = planJob();
    await caller(ctxFor("BRAND")).aiEdit({
      id: "own",
      theme: "light",
      prompt: "something else",
      planJobId: "plan-1",
      plan,
    });
    expect(withAiJob).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "BRAND" }),
      "map",
      "map.edit",
      expect.any(Function),
      { free: true },
    );
    expect(queue.enqueue).toHaveBeenCalledWith(
      "map_style",
      "BRAND",
      {
        mapId: "own",
        theme: "light",
        prompt: "night look",
        mode: "edit",
        plan,
        planJobId: "plan-1",
      },
      1,
    );
  });

  it.each([
    ["someone else's", { creatorId: "OTHER_BRAND" }],
    ["an unfinished", { status: "RUNNING" }],
    ["another map's", { payload: { mapId: "x", theme: "light", prompt: "p", mode: "plan" } }],
    ["the other theme's", { payload: { mapId: "own", theme: "dark", prompt: "p", mode: "plan" } }],
    ["an edit job as a", { payload: { mapId: "own", theme: "light", prompt: "p" } }],
    ["an old", { createdAt: new Date(Date.now() - 2 * 60 * 60_000) }],
  ])("refuses %s plan", async (_name, over) => {
    JOBS["plan-1"] = planJob(over as Partial<PlanJob>);
    await expect(
      caller(ctxFor("BRAND")).aiEdit({
        id: "own",
        theme: "light",
        prompt: "x",
        planJobId: "plan-1",
        plan,
      }),
    ).rejects.toMatchObject({ message: "That plan has expired. Ask again." });
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it("runs each plan once", async () => {
    JOBS["plan-1"] = planJob();
    USED.add("plan-1");
    await expect(
      caller(ctxFor("BRAND")).aiEdit({
        id: "own",
        theme: "light",
        prompt: "x",
        planJobId: "plan-1",
        plan,
      }),
    ).rejects.toMatchObject({ message: "That plan has already been run. Ask again." });
  });
});

describe("Ask AI snapshot check (maps.custom.aiLook)", () => {
  const image = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

  it("queues a look at the picture, counting the quota", async () => {
    await caller(ctxFor("BRAND")).aiLook({ id: "own", theme: "dark", prompt: "night", image });
    expect(withAiJob).toHaveBeenCalledTimes(1);
    expect(queue.enqueue).toHaveBeenCalledWith(
      "map_style",
      "BRAND",
      { mapId: "own", theme: "dark", prompt: "night", mode: "look", image },
      1,
    );
  });

  it("refuses another brand's map and anything that isn't a picture", async () => {
    await expect(
      caller(ctxFor("BRAND")).aiLook({ id: "other", theme: "dark", prompt: "x", image }),
    ).rejects.toMatchObject({ message: "Map not found" });
    await expect(
      caller(ctxFor("BRAND")).aiLook({
        id: "own",
        theme: "dark",
        prompt: "x",
        image: "https://example.com/a.jpg",
      }),
    ).rejects.toThrow();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
});
