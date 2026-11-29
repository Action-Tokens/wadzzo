import { describe, expect, it } from "vitest";

import { fontsInStyle, imagesInStyle, replaceFont } from "../assets";
import type { StyleSpecification } from "../doc";

const style = (): StyleSpecification =>
  ({
    version: 8,
    sources: {},
    layers: [
      {
        id: "a",
        type: "symbol",
        source: "s",
        layout: { "text-field": "x", "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"] },
      },
      {
        id: "b",
        type: "symbol",
        source: "s",
        layout: {
          "text-field": "x",
          "text-font": [
            "step",
            ["zoom"],
            ["literal", ["DIN Pro Regular"]],
            10,
            ["literal", ["DIN Pro Bold", "Arial Unicode MS Bold"]],
          ],
          "icon-image": ["match", ["get", "class"], "park", "park-11", "dot-11"],
        },
      },
      { id: "c", type: "symbol", source: "s", layout: { "text-field": "x" } },
      { id: "d", type: "fill", source: "s", paint: { "fill-pattern": "hatch" } },
      { id: "e", type: "symbol", source: "s", layout: { "icon-image": "{maki}-15" } },
    ],
  }) as unknown as StyleSpecification;

describe("fonts", () => {
  it("lists font stacks with the layers using them, most used first", () => {
    const fonts = fontsInStyle(style());
    expect(fonts[0]).toEqual({
      stack: ["DIN Pro Bold", "Arial Unicode MS Bold"],
      layers: ["a", "b"],
    });
    expect(fonts.map((f) => f.stack[0])).toContain("DIN Pro Regular");
    // c has no text-font: the default font.
    expect(fonts.find((f) => f.layers.includes("c"))!.stack[0]).toBe("Open Sans Regular");
  });

  it("swaps a stack everywhere, inside expressions too", () => {
    const s = style();
    const n = replaceFont(s, ["DIN Pro Bold", "Arial Unicode MS Bold"], ["Roboto Bold"]);
    expect(n).toBe(2);
    expect(fontsInStyle(s).find((f) => f.stack[0] === "Roboto Bold")!.layers).toEqual(["a", "b"]);
    expect(JSON.stringify(s.layers[1])).toContain('["literal",["DIN Pro Regular"]]');
  });
});

describe("images", () => {
  it("finds image names in plain values and expression outputs, not data templates", () => {
    const images = imagesInStyle(style());
    expect([...images.keys()].sort()).toEqual(["dot-11", "hatch", "park-11"]);
    expect(images.get("park-11")).toEqual(["b"]);
  });
});
