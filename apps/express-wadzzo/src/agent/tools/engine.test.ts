import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db", () => ({ db: { platform: { findUnique: vi.fn() } } }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn() }));

import { Run } from "../run";
import { agentTools } from "./index";
import { engineTools } from "./engine";

const SECRET = "k".repeat(40);
const brand = { creatorId: "b1", platformId: "wadzzo" } as never;
const tool = (name: string) => engineTools.find((t) => t.name === name)!;

type Sent = { url: string; auth: string | null; body: Record<string, unknown> };
let sent: Sent[] = [];
let replies: ((body: Record<string, unknown>) => { status: number; body: unknown })[] = [];

beforeEach(() => {
  sent = [];
  replies = [];
  vi.stubEnv("AGENT_ACTION_SECRET", SECRET);
  vi.stubEnv("AGENT_ACTION_URL", "http://brand.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      sent.push({ url, auth: new Headers(init.headers).get("authorization"), body });
      const reply = (replies.shift() ?? (() => ({ status: 200, body: {} })))(body);
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const newRun = () => new Run("job1", brand, "conv1", { engine: true });

describe("the brand's portal functions, from the task server", () => {
  it("find_actions asks the brand app with the secret and this run's job", async () => {
    replies.push(() => ({
      status: 200,
      body: {
        actions: [
          { id: "fan.asset.myAssets", kind: "read", title: "List your store items", danger: false },
        ],
      },
    }));
    replies.push(() => ({ status: 200, body: { input: {} } }));
    const out = await tool("find_actions").run({ what: "store items" }, newRun());
    expect(sent[0]).toEqual({
      url: "http://brand.test/api/agent/act",
      auth: `Bearer ${SECRET}`,
      body: { jobId: "job1", op: "find", what: "store items" },
    });
    expect(sent[1]?.body).toEqual({ jobId: "job1", op: "shape", id: "fan.asset.myAssets" });
    expect(JSON.stringify(out.model)).toContain("List your store items");
  });

  it("run_action gives a read's data to the model", async () => {
    replies.push(() => ({ status: 200, body: { data: [{ code: "GOLD" }] } }));
    const run = newRun();
    const out = await tool("run_action").run({ id: "fan.asset.myAssets", input: undefined }, run);
    expect(out.model).toEqual({ data: [{ code: "GOLD" }] });
    expect(out.detail).toBe("Looked it up");
    expect(run.actions).toHaveLength(0);
  });

  it("run_action turns a change into one card to confirm, and runs nothing", async () => {
    const change = { id: "maps.layer.update", title: "Rename a map layer", danger: false };
    const fields = [{ key: "name", label: "Name", kind: "text", required: true }];
    replies.push(() => ({ status: 200, body: { change, fields } }));
    const run = newRun();
    const input = { id: "l1", name: "Drinks", icon: "Pill", color: "#000000" };
    await tool("run_action").run({ id: change.id, input }, run);
    expect(sent).toHaveLength(1);
    expect(run.actions).toHaveLength(1);
    expect(run.actions[0]?.action).toEqual({ type: "run_action", action: change, input, fields });
  });

  it("the model is told the chat asks the rest, and to say one short line", async () => {
    const change = { id: "fan.post.create", title: "Write a post", danger: false };
    const fields = [{ key: "content", label: "Content", kind: "textarea", required: true }];
    replies.push(() => ({ status: 200, body: { change, fields } }));
    const out = JSON.stringify(
      await tool("run_action").run({ id: change.id, input: { heading: "Hi" } }, newRun()),
    );
    expect(out).toMatch(/asks the person the remaining questions/i);
    expect(out).toMatch(/one short line/i);
    expect(tool("run_action").description).toMatch(/as soon as you know which change/i);
  });

  it("with nothing left to ask, the model doesn't promise questions", async () => {
    const change = {
      id: "fan.creator.updateCreatorProfile",
      title: "Change your bio",
      danger: false,
    };
    const fields = [
      { key: "description", label: "Description", kind: "textarea", required: false },
    ];
    replies.push(() => ({
      status: 200,
      body: { change, fields, input: { description: "Fresh finds" } },
    }));
    const out = JSON.stringify(
      await tool("run_action").run(
        { id: change.id, input: { description: "Fresh finds" } },
        newRun(),
      ),
    );
    expect(out).toMatch(/nothing is left to ask/i);
    expect(out).not.toMatch(/a few questions/i);
  });

  it("a change the wallet signs is marked so, and the model is told the card does it", async () => {
    const change = {
      id: "fan.item.create",
      title: "Make a new store item",
      danger: false,
      wallet: true,
    };
    replies.push(() => ({ status: 200, body: { change, fields: [] } }));
    const run = newRun();
    const out = await tool("run_action").run({ id: change.id, input: { name: "Cap" } }, run);
    expect(run.actions[0]?.action).toMatchObject({ action: { wallet: true } });
    expect(JSON.stringify(out)).toMatch(/wallet/i);
  });

  it("the card gets the input the brand app cleaned (no made-up pictures)", async () => {
    const change = { id: "fan.item.update", title: "Change a store item", danger: false };
    const cleaned = { assetId: 1, name: "Cap" };
    replies.push(() => ({ status: 200, body: { change, fields: [], input: cleaned } }));
    const run = newRun();
    await tool("run_action").run(
      { id: change.id, input: { ...cleaned, thumbnail: "https://placehold.co/1.png" } },
      run,
    );
    expect((run.actions[0]?.action as { input: unknown }).input).toEqual(cleaned);
  });

  it("a refusal becomes advice for the model, and no card", async () => {
    replies.push(() => ({ status: 403, body: { error: "Only the brand itself can use this." } }));
    const run = newRun();
    const out = await tool("run_action").run({ id: "maps.layer.update", input: {} }, run);
    expect(out.model).toBe("You can't use that here; say which portal page does it.");
    expect(run.actions).toHaveLength(0);
  });

  it("a bad input goes back to the model to fix", async () => {
    replies.push(() => ({ status: 400, body: { error: "name: Required" } }));
    await expect(
      tool("run_action").run({ id: "maps.layer.update", input: {} }, newRun()),
    ).rejects.toThrow("name: Required");
  });

  it("tells the model to try the portal functions before sending anyone to a page", () => {
    const d = tool("find_actions").description;
    expect(d).toMatch(/store/i);
    expect(d).toMatch(/hunt/i);
    expect(d).toMatch(/before[^.]*open_page/i);
  });

  it("is offered only when the brand itself is chatting", () => {
    const names = (engine: boolean) => agentTools(engine).map((t) => t.name);
    expect(names(true)).toEqual(expect.arrayContaining(["find_actions", "run_action"]));
    expect(names(false)).not.toContain("find_actions");
    expect(names(false)).not.toContain("run_action");
  });
});
