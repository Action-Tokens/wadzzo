import { describe, expect, it } from "vitest";

import { parseErrorLine, pathLine } from "../json-lines";

const style = {
  version: 8,
  sources: { composite: { type: "vector", url: "mapbox://x" } },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#eee" } },
    { id: "water", type: "fill", source: "composite", paint: { "fill-color": "nope" } },
  ],
};
const text = JSON.stringify(style, null, 2);
const lineOf = (needle: string) => text.split("\n").findIndex((l) => l.includes(needle)) + 1;

describe("JSON error lines", () => {
  it("finds a path's line", () => {
    expect(pathLine(text, "layers[1].paint.fill-color")).toBe(lineOf('"fill-color"'));
    expect(pathLine(text, "layers[0]")).toBe(lineOf('"id": "bg"') - 1);
    expect(pathLine(text, "sources.composite.url")).toBe(lineOf('"url"'));
    expect(pathLine(text, "")).toBe(1);
  });

  it("finds a parse error's line", () => {
    expect(parseErrorLine('{\n  "a": 1,\n  "b": }')).toBe(3);
    expect(parseErrorLine('{\n  "a": [1, 2,\n  ]\n}')).toBe(3);
    expect(parseErrorLine('{\n  "a": "x\\"y"\n}')).toBeNull();
    expect(parseErrorLine(text)).toBeNull();
    expect(parseErrorLine("{} x")).toBe(1);
  });
});
