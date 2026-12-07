import type { LayerSpecification, SourceSpecification, StyleSpecification } from "@mapbox/mapbox-gl-style-spec";
import { describe, expect, it } from "vitest";

import { drawingsOf, lookLayerId, syncDrawings, type MapLike } from "..";

const style: StyleSpecification = {
  version: 8,
  sources: {
    streets: { type: "vector", url: "mapbox://x" },
    "wz-draw-lab12cd34": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  layers: [
    { id: "water", type: "fill", source: "streets", "source-layer": "water" },
    { id: "wz-draw-lab12cd34-fill", type: "fill", source: "wz-draw-lab12cd34" },
    { id: "wz-draw-lab12cd34-line", type: "line", source: "wz-draw-lab12cd34" },
  ],
};

/** A stand-in for a mapbox-gl map: a style with sources and layers, and the calls made on it. */
function fakeMap(init?: { sources?: Record<string, SourceSpecification>; layers?: LayerSpecification[] }) {
  let sources: Record<string, SourceSpecification> = { ...(init?.sources ?? {}) };
  let layers: LayerSpecification[] = [...(init?.layers ?? [])];
  const calls: string[] = [];
  const map: MapLike = {
    getSource: (id) => sources[id],
    addSource: (id, s) => {
      calls.push(`+source ${id}`);
      sources[id] = s;
    },
    removeSource: (id) => {
      calls.push(`-source ${id}`);
      delete sources[id];
    },
    getLayer: (id) => layers.find((l) => l.id === id),
    addLayer: (l) => {
      calls.push(`+layer ${l.id}`);
      layers.push(l);
    },
    removeLayer: (id) => {
      calls.push(`-layer ${id}`);
      layers = layers.filter((l) => l.id !== id);
    },
    getStyle: () => ({ sources, layers }),
  };
  return {
    map,
    calls,
    layerIds: () => layers.map((l) => l.id),
    sourceIds: () => Object.keys(sources),
    /** What mapbox does on setStyle: everything added at runtime is gone. */
    replaceStyle: () => {
      sources = { ...(init?.sources ?? {}) };
      layers = [...(init?.layers ?? [])];
    },
  };
}

describe("lookLayerId", () => {
  it("is the last designed layer turned on", () => {
    expect(lookLayerId(["a", "b", "c"], new Set(["a", "b"]))).toBe("b");
  });
  it("is null when no designed layer is on", () => {
    expect(lookLayerId(["c"], new Set(["a"]))).toBeNull();
  });
  it("ignores a layer that lost its design", () => {
    expect(lookLayerId(["a", "b"], new Set(["a"]))).toBe("a");
  });
});

describe("drawingsOf", () => {
  it("keeps only the drawn parts, renamed into the overlay's own ids", () => {
    const d = drawingsOf(style, "L1");
    expect(d.ns).toBe("L1");
    expect(Object.keys(d.sources)).toEqual(["wz-draw-ov-L1-lab12cd34"]);
    expect(d.layers.map((l) => [l.id, (l as { source: string }).source])).toEqual([
      ["wz-draw-ov-L1-lab12cd34-fill", "wz-draw-ov-L1-lab12cd34"],
      ["wz-draw-ov-L1-lab12cd34-line", "wz-draw-ov-L1-lab12cd34"],
    ]);
  });
  it("doesn't change the style it read", () => {
    drawingsOf(style, "L1");
    expect(style.layers[1]!.id).toBe("wz-draw-lab12cd34-fill");
  });
});

describe("syncDrawings", () => {
  const a = drawingsOf(style, "A");
  const b = drawingsOf(style, "B");

  it("adds wanted drawings and removes the ones no longer wanted", () => {
    const f = fakeMap();
    syncDrawings(f.map, [a, b]);
    expect(f.layerIds()).toEqual([
      "wz-draw-ov-A-lab12cd34-fill",
      "wz-draw-ov-A-lab12cd34-line",
      "wz-draw-ov-B-lab12cd34-fill",
      "wz-draw-ov-B-lab12cd34-line",
    ]);
    syncDrawings(f.map, [b]);
    expect(f.layerIds()).toEqual(["wz-draw-ov-B-lab12cd34-fill", "wz-draw-ov-B-lab12cd34-line"]);
    expect(f.sourceIds()).toEqual(["wz-draw-ov-B-lab12cd34"]);
  });

  it("does nothing the second time", () => {
    const f = fakeMap();
    syncDrawings(f.map, [a]);
    f.calls.length = 0;
    syncDrawings(f.map, [a]);
    expect(f.calls).toEqual([]);
  });

  it("adds everything again after the style was replaced", () => {
    const f = fakeMap();
    syncDrawings(f.map, [a]);
    f.replaceStyle();
    syncDrawings(f.map, [a]);
    expect(f.layerIds()).toEqual(["wz-draw-ov-A-lab12cd34-fill", "wz-draw-ov-A-lab12cd34-line"]);
  });

  it("leaves the base style's own drawings alone", () => {
    const f = fakeMap({ sources: style.sources, layers: style.layers });
    syncDrawings(f.map, [a]);
    syncDrawings(f.map, []);
    expect(f.layerIds()).toEqual(["water", "wz-draw-lab12cd34-fill", "wz-draw-lab12cd34-line"]);
  });
});
