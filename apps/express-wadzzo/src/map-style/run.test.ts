import { describe, expect, it, vi } from "vitest";

import { layerFolderOf, type StyleSpecification } from "@wadzzo/map-style";

import type { ModelEdit } from "./convert";

vi.mock("../lib/db", () => ({ db: {} }));
vi.mock("../lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const { checkAnswer } = await import("./run");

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
