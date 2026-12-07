import { describe, expect, it } from "vitest";

import { deleteLayerText, designState } from "../layer-dialog-text";

describe("the layer dialog's map design line", () => {
  it("a layer without a design offers to add one", () => {
    expect(designState(null)).toEqual({ kind: "none" });
  });

  it("a layer with one offers to edit or remove it, saying when it's still a draft", () => {
    expect(designState({ id: "M1", published: true })).toEqual({
      kind: "has",
      id: "M1",
      note: "Turning the layer on changes how the map looks.",
    });
    expect(designState({ id: "M1", published: false })).toEqual({
      kind: "has",
      id: "M1",
      note: "Not published yet: it doesn't change the map until you publish it.",
    });
  });
});

describe("deleting a layer", () => {
  it("warns that its map design goes too", () => {
    expect(deleteLayerText({ pins: 0, hotspots: 0, design: { id: "M1", published: true } })).toBe(
      "It's empty. Fans lose the chip. Its map design is deleted too.",
    );
  });

  it("says what stays on the map, without a design", () => {
    expect(deleteLayerText({ pins: 3, hotspots: 1, design: null })).toBe(
      "Its 3 pins and 1 hotspot stay on the map as regular ones. Fans lose the chip.",
    );
  });
});
