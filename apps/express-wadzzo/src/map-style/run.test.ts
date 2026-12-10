import { describe, expect, it, vi } from "vitest";

import type { MapStyleResult } from "@wadzzo/agent-contract";
import { layerFolderOf, planGroupNames, type StyleSpecification } from "@wadzzo/map-style";

import type { ModelEdit } from "./convert";

// The platform key the run falls back to (the model itself is mocked below).
vi.hoisted(() => {
  process.env.OPENAI_API_KEY ??= "test-key";
});
const jobUpdate = vi.hoisted(() => vi.fn(async () => ({})));
const mapDraft = vi.hoisted((): { draft: unknown } => ({ draft: null }));
vi.mock("../lib/db", () => ({
  db: {
    job: { update: jobUpdate },
    customMap: { findUnique: vi.fn(async () => mapDraft) },
    // The AI usage log (written through raw SQL).
    $executeRawUnsafe: vi.fn(async () => 1),
    $queryRawUnsafe: vi.fn(async () => []),
  },
}));
vi.mock("../lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
const setJobProgress = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress }));
// The model: each structured call answers with `answer` and records what it was sent.
const model = vi.hoisted((): { answer: unknown; sent: unknown[] } => ({ answer: {}, sent: [] }));
vi.mock("@wadzzo/ai", async (orig) => ({
  ...(await orig<object>()),
  chatModel: () => ({
    withStructuredOutput() {
      return {
        invoke: async (messages: unknown) => {
          model.sent.push(messages);
          return model.answer;
        },
      };
    },
  }),
}));

const { checkAnswer, runMapStyleJob } = await import("./run");

const style = {
  version: 8,
  sources: { x: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
  layers: [
    {
      id: "water",
      type: "fill",
      source: "x",
      metadata: { "mapbox:group": "Land & water, water" },
      paint: { "fill-color": "#aad" },
    },
    {
      id: "road",
      type: "line",
      source: "x",
      metadata: { "mapbox:group": "Road network, roads" },
      paint: { "line-color": "#fff" },
    },
  ],
} as unknown as StyleSpecification;

const water = layerFolderOf(style.layers[0]!).title;

const set = (layer: string, name: string): ModelEdit =>
  ({
    op: "setProperty",
    layer,
    kind: "paint",
    name,
    valueJson: '"#123456"',
  }) as ModelEdit;

describe("checkAnswer with a scope", () => {
  it("leaves out edits outside the groups the person chose, saying why", () => {
    const r = checkAnswer(
      "job",
      style,
      [set("water", "fill-color"), set("road", "line-color")],
      [],
      [water],
    );
    expect(r.ok.map((e) => ("layer" in e ? e.layer : null))).toEqual(["water"]);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0]!.reason).toContain("Outside the part of the map you chose");
    expect(r.failed[0]!.reason).toContain(water);
  });

  it("keeps everything without a scope", () => {
    const r = checkAnswer("job", style, [set("water", "fill-color"), set("road", "line-color")]);
    expect(r.ok).toHaveLength(2);
    expect(r.skipped).toEqual([]);
  });
});

describe("the snapshot check (mode look)", () => {
  const image = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  const job = (payload: Record<string, unknown>) =>
    ({ id: "job", payload: { mapId: "m", theme: "dark", prompt: "night", ...payload } }) as never;

  it("shows the model the picture and returns its notes", async () => {
    model.sent = [];
    model.answer = {
      good: false,
      notes: [
        { text: " Street names are hard to read. ", ask: "Make street names lighter" },
        { text: "", ask: "dropped: no text" },
      ],
    };
    const out = await runMapStyleJob(job({ mode: "look", image }));
    expect(out.look).toEqual({
      good: false,
      notes: [{ text: "Street names are hard to read.", ask: "Make street names lighter" }],
    });
    expect(out.edits).toEqual([]);
    expect(JSON.stringify(model.sent[0])).toContain(image);
    // The picture isn't kept in the job afterwards.
    expect(jobUpdate).toHaveBeenCalledWith({
      where: { id: "job" },
      data: { payload: { mapId: "m", theme: "dark", prompt: "night", mode: "look" } },
    });
  });

  it("says it looks right when there's nothing to note", async () => {
    model.answer = { good: true, notes: [] };
    const out = await runMapStyleJob(job({ mode: "look", image }));
    expect(out.look).toEqual({ good: true, notes: [] });
    expect(out.summary).toMatch(/looks right/);
  });

  it("refuses a look without a picture, or with a link instead of one", async () => {
    await expect(runMapStyleJob(job({ mode: "look" }))).rejects.toThrow();
    await expect(
      runMapStyleJob(job({ mode: "look", image: "https://example.com/a.jpg" })),
    ).rejects.toThrow();
  });
});

describe("a run made part by part", () => {
  it("shares the parts done so far while the rest is made, then the final result", async () => {
    mapDraft.draft = { styles: { light: style } };
    model.answer = { summary: "Navy water", edits: [set("water", "fill-color")] };
    setJobProgress.mockClear();
    const [g1, g2] = planGroupNames(style);
    const out = await runMapStyleJob({
      id: "job",
      payload: {
        mapId: "m",
        theme: "light",
        prompt: "night",
        mode: "edit",
        plan: {
          summary: "A night look",
          parts: [
            { id: "p1", title: "Water", instruction: "navy water", groups: [g1] },
            { id: "p2", title: "Roads", instruction: "dim roads", groups: [g2] },
          ],
        },
      },
    } as never);
    const partials = setJobProgress.mock.calls
      .map((c) => (c[2] as { partial?: MapStyleResult }).partial)
      .filter(Boolean);
    // One after the first part; none after the last (the final result follows).
    expect(partials).toHaveLength(1);
    expect(partials[0]).toMatchObject({ summary: "A night look", soFar: { done: 1, total: 2 } });
    expect(partials[0]!.edits).toHaveLength(1);
    expect(out.soFar).toBeUndefined();
    expect(out.edits.length).toBeGreaterThan(0);
  });
});
