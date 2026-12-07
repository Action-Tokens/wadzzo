import { describe, expect, it, vi } from "vitest";

vi.mock("~/utils/api", () => ({ api: {} }));

import { fanLayerDesigns } from "./layer-designs";

const design = (id: string) => ({ id, version: 2, has3d: true });
const chip = (id: string, d: ReturnType<typeof design> | null) => ({
  id,
  name: id,
  icon: "Hospital",
  color: "#E5484D",
  pinCount: 1,
  design: d,
});

describe("fanLayerDesigns", () => {
  const layers = [chip("A", design("MA")), chip("B", null), chip("C", design("MC"))];
  const base = design("BASE");

  it("takes the look from the last designed layer on; the others add their drawings", () => {
    expect(fanLayerDesigns({ regular: true, layers: ["C", "B", "A"] }, layers, base)).toEqual({
      look: design("MA"),
      overlays: [design("MC")],
    });
  });

  it("falls back to the platform base look when no designed layer is on", () => {
    expect(fanLayerDesigns({ regular: true, layers: ["B"] }, layers, base)).toEqual({
      look: base,
      overlays: [],
    });
    expect(fanLayerDesigns({ regular: true, layers: [] }, layers, null)).toEqual({
      look: null,
      overlays: [],
    });
  });

  it("ignores a layer that's on but no longer listed (its chip is gone)", () => {
    expect(fanLayerDesigns({ regular: true, layers: ["A", "Z"] }, layers, base).look).toEqual(
      design("MA"),
    );
  });

  it("copes with an older server that sends no design", () => {
    const old = [{ id: "A", name: "A", icon: "Hospital", color: "#000", pinCount: 1 }];
    expect(fanLayerDesigns({ regular: true, layers: ["A"] }, old, base).look).toEqual(base);
  });
});
