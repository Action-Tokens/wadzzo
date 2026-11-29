import { describe, expect, it } from "vitest";

import { countFeatures, drawLayerSchema, importGeoJSON, newDrawLayer, roundGeometry } from "..";

describe("draw helpers", () => {
  it("names new layers Drawing N without clashing", () => {
    const a = newDrawLayer({ drawings: [] });
    expect(a.name).toBe("Drawing 1");
    expect(newDrawLayer({ drawings: [a, { ...a, name: "Drawing 2" }] }).name).toBe("Drawing 3");
    expect(drawLayerSchema.safeParse(a).success).toBe(true);
    expect(a.id).toMatch(/^l[a-z0-9]{8}$/);
  });

  it("imports GeoJSON: flattens collections, maps name/description, skips the unusable", () => {
    const r = importGeoJSON({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [90, 23] },
          properties: { name: "Stage", description: "Main stage" },
        },
        {
          type: "Feature",
          properties: { title: 7 },
          geometry: {
            type: "GeometryCollection",
            geometries: [
              {
                type: "LineString",
                coordinates: [
                  [90, 23],
                  [91, 24],
                ],
              },
              { type: "Point", coordinates: [] },
            ],
          },
        },
        { type: "Feature", geometry: null, properties: {} },
        42,
      ],
    });
    expect(r.features.map((f) => [f.geometry.type, f.properties.label, f.properties.note])).toEqual(
      [
        ["Point", "Stage", "Main stage"],
        ["LineString", "7", undefined],
      ],
    );
    expect(r.skipped).toBe(3);
    expect(new Set(r.features.map((f) => f.properties.id)).size).toBe(2);
  });

  it("stops at the room left", () => {
    const fc = {
      type: "FeatureCollection",
      features: Array.from({ length: 5 }, () => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [0, 0] },
        properties: {},
      })),
    };
    const r = importGeoJSON(fc, 3);
    expect(r.features).toHaveLength(3);
    expect(r.skipped).toBe(2);
    expect(
      countFeatures({ drawings: [{ ...newDrawLayer({ drawings: [] }), features: r.features }] }),
    ).toBe(3);
  });

  it("rounds coordinates to 7 decimals", () => {
    expect(roundGeometry({ type: "Point", coordinates: [90.123456789, 23.987654321] })).toEqual({
      type: "Point",
      coordinates: [90.1234568, 23.9876543],
    });
  });
});

describe("drawPopupInfo", () => {
  it("only features with a note get a popup", async () => {
    const { drawPopupInfo } = await import("..");
    expect(drawPopupInfo({ label: "Stage", note: " Doors 7pm " })).toEqual({
      title: "Stage",
      note: "Doors 7pm",
    });
    expect(drawPopupInfo({ note: "x" })).toEqual({ note: "x" });
    expect(drawPopupInfo({ label: "Stage" })).toBeNull();
    expect(drawPopupInfo(null)).toBeNull();
  });
});
