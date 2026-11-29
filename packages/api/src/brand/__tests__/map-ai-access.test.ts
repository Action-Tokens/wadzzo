import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The real custom map router and access rules for the editor's "Ask AI", against a stand-in
// database and job queue.
vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

const queue = { enqueue: vi.fn(), poll: vi.fn() };
vi.mock("../lib/jobs", () => ({ jobQueue: () => queue }));
const withAiQuota = vi.fn(async (_userId: string, _kind: string, work: () => Promise<unknown>) =>
  work(),
);
vi.mock("../server/ai/openai", () => ({ withAiQuota }));

const SITE = { id: "clintoncounty", name: "Clinton County", isRoot: false };
const MAPS: Record<string, { id: string; platformId: string; creatorId: string | null }> = {
  own: { id: "own", platformId: "clintoncounty", creatorId: "BRAND" },
  other: { id: "other", platformId: "clintoncounty", creatorId: "OTHER_BRAND" },
};

function ctxFor(callerId: string) {
  const db = {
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
type Caller = { aiEdit: Proc; aiPoll: Proc };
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
  withAiQuota.mockClear();
});

describe("Ask AI (maps.custom.aiEdit / aiPoll)", () => {
  it("queues a map_style job for the asker on a map they can edit, counting their quota", async () => {
    await expect(
      caller(ctxFor("BRAND")).aiEdit({ id: "own", theme: "dark", prompt: "make water navy" }),
    ).resolves.toEqual({ jobId: "job-1" });
    expect(withAiQuota).toHaveBeenCalledWith("BRAND", "text", expect.any(Function));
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
