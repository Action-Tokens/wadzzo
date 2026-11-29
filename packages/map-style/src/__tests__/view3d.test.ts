import { describe, expect, it } from "vitest";

import { styleSupports3d, templateSupports3d } from "../view3d";

describe("3D support", () => {
  it("knows the 3D templates", () => {
    expect(templateSupports3d("wadzzo-3d")).toBe(true);
    expect(templateSupports3d("standard-satellite")).toBe(true);
    expect(templateSupports3d("light")).toBe(false);
    expect(templateSupports3d("streets")).toBe(false);
    expect(templateSupports3d("imported")).toBe(false);
  });

  it("reads it from a style: an import, 3D buildings or models", () => {
    expect(styleSupports3d({ layers: [], imports: [{ id: "basemap" }] })).toBe(true);
    expect(
      styleSupports3d({ layers: [{ id: "b", type: "fill-extrusion", source: "s" }] as never }),
    ).toBe(true);
    expect(styleSupports3d({ layers: [{ id: "bg", type: "background" }] })).toBe(false);
    expect(styleSupports3d({ layers: [] })).toBe(false);
  });
});

describe("withoutCamera", () => {
  it("drops the style's own camera and keeps the rest", async () => {
    const { withoutCamera } = await import("../build");
    const style = {
      version: 8,
      center: [-74, 40.7],
      zoom: 11,
      pitch: 30,
      bearing: 5,
      sources: {},
      layers: [],
    };
    expect(withoutCamera(style as never)).toEqual({ version: 8, sources: {}, layers: [] });
  });
});
