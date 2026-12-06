import { beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/map-ai/:jobId/events against a stand-in session and job queue.
const session = vi.hoisted(() => ({ current: null as { user: { id: string } } | null }));
vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn(async () => session.current) }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
const poll = vi.hoisted(() => vi.fn());
vi.mock("../lib/jobs", () => ({ jobQueue: () => ({ poll }) }));

const { GET } = await import("../rest/map-ai-events");

const job = (over: Record<string, unknown>) => ({
  jobId: "j",
  type: "map_style",
  creatorId: "BRAND",
  status: "processing",
  result: undefined,
  progress: 0,
  steps: [],
  ...over,
});

const call = () =>
  GET(new Request("http://x/api/map-ai/j/events"), { params: Promise.resolve({ jobId: "j" }) });

/** The `data:` events of a finished stream, parsed. */
async function events(res: Response) {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((b) => b.startsWith("data: "))
    .map((b) => JSON.parse(b.slice(6)) as Record<string, unknown>);
}

beforeEach(() => {
  session.current = { user: { id: "BRAND" } };
  poll.mockReset();
});

describe("Ask AI event stream", () => {
  it("needs a signed-in person", async () => {
    session.current = null;
    expect((await call()).status).toBe(401);
  });

  it("hides other people's jobs and other kinds of job", async () => {
    poll.mockResolvedValue(job({ creatorId: "SOMEONE_ELSE" }));
    expect((await call()).status).toBe(404);
    poll.mockResolvedValue(job({ type: "agent_run" }));
    expect((await call()).status).toBe(404);
  });

  it("sends each change, the parts done so far, then the result, and ends", async () => {
    const partial = { summary: "s", edits: [], skipped: [], soFar: { done: 1, total: 2 } };
    const result = { summary: "s", edits: [], skipped: [] };
    const step = { id: "a", label: "Water", status: "done" };
    poll
      .mockResolvedValueOnce(job({}))
      .mockResolvedValueOnce(job({})) // unchanged: not sent again
      .mockResolvedValueOnce(job({ steps: [step], result: partial }))
      .mockResolvedValue(job({ status: "completed", steps: [step], result }));
    const res = await call();
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const sent = await events(res);
    expect(sent.map((e) => e.status)).toEqual(["processing", "processing", "completed"]);
    expect(sent[1]).toMatchObject({ partial, result: null });
    expect(sent[2]).toMatchObject({ result, partial: null });
  });
});
