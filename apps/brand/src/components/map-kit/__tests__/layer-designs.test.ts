import { describe, expect, it, vi } from "vitest";

import type { StyleSpecification } from "@wadzzo/map-style";

import { loadOverlayDrawings, pickLayerDesigns, type DesignRef } from "../layer-designs";

const d = (id: string, published = true): DesignRef & { published: boolean } => ({
  id,
  version: 2,
  has3d: true,
  published,
});
const designs = new Map([
  ["A", d("MA")],
  ["B", d("MB")],
  ["C", d("MC", false)],
]);
const base = d("BASE");

describe("pickLayerDesigns", () => {
  it("takes the look from the last designed layer on, and the others' drawings", () => {
    const r = pickLayerDesigns({ order: ["A", "none", "B"], designs, base });
    expect(r.look?.id).toBe("MB");
    expect(r.overlays.map((o) => o.id)).toEqual(["MA"]);
  });

  it("falls back to the base look, then to none", () => {
    expect(pickLayerDesigns({ order: ["none"], designs, base }).look?.id).toBe("BASE");
    expect(pickLayerDesigns({ order: ["none"], designs, base: null }).look).toBeNull();
  });

  it("a draft design changes nothing", () => {
    const r = pickLayerDesigns({ order: ["A", "C"], designs, base });
    expect(r.look?.id).toBe("MA");
    expect(r.overlays).toEqual([]);
  });

  it("an unpublished base look gives no look", () => {
    expect(pickLayerDesigns({ order: [], designs, base: d("BASE", false) }).look).toBeNull();
  });
});

const styleWithDrawing: StyleSpecification = {
  version: 8,
  sources: { "wz-draw-l1": { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
  layers: [{ id: "wz-draw-l1-fill", type: "fill", source: "wz-draw-l1" }],
};

describe("loadOverlayDrawings", () => {
  it("fetches each overlay's style for the theme and keeps its drawings", async () => {
    const fetchStyle = vi.fn(async (_url: string) => styleWithDrawing);
    const out = await loadOverlayDrawings([d("MA")], "dark", fetchStyle);
    expect(fetchStyle).toHaveBeenCalledWith("/api/maps/MA/style/dark?v=2");
    expect(out).toHaveLength(1);
    expect(out[0]!.layers[0]!.id.startsWith("wz-draw-ov-")).toBe(true);
  });

  it("names overlays by theme and version, so a theme change replaces them", async () => {
    const fetchStyle = async () => styleWithDrawing;
    const [light] = await loadOverlayDrawings([d("MA")], "light", fetchStyle);
    const [dark] = await loadOverlayDrawings([d("MA")], "dark", fetchStyle);
    expect(light!.ns).not.toBe(dark!.ns);
  });

  it("skips an overlay whose style can't be fetched", async () => {
    const fetchStyle = vi.fn(async (url: string) => {
      if (url.includes("MB")) throw new Error("404");
      return styleWithDrawing;
    });
    const out = await loadOverlayDrawings([d("MA"), d("MB")], "light", fetchStyle);
    expect(out.map((o) => o.ns.split("_")[0])).toEqual(["MA"]);
  });
});
