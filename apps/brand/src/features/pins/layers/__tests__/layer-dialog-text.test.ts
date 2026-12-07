import { describe, expect, it } from "vitest";

import {
  deleteLayerText,
  designButtonText,
  designState,
  publishScope,
} from "../layer-dialog-text";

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
      "It's empty. Fans can't turn it on any more. Its map design is deleted too.",
    );
  });

  it("says what stays on the map, without a design", () => {
    expect(deleteLayerText({ pins: 3, hotspots: 1, design: null })).toBe(
      "Its 3 pins and 1 hotspot stay on the map as regular ones. Fans can't turn it on any more.",
    );
  });

  it("says one pin stays (singular)", () => {
    expect(deleteLayerText({ pins: 1, hotspots: 0, design: null })).toBe(
      "Its 1 pin stays on the map as a regular one. Fans can't turn it on any more.",
    );
  });
});

describe("the panel's design button", () => {
  it("names the layer, so each row's button is told apart", () => {
    expect(designButtonText({ name: "Food stalls", design: null })).toEqual({
      label: "Design",
      ariaLabel: "Give Food stalls its own map design",
    });
    expect(designButtonText({ name: "Food stalls", design: { published: true } })).toEqual({
      label: "Design",
      ariaLabel: "Open Food stalls' map design",
    });
    expect(designButtonText({ name: "Food stalls", design: { published: false } })).toEqual({
      label: "Draft",
      ariaLabel: "Open Food stalls' map design (a draft: it doesn't change the map yet)",
    });
  });

  it("calls the regular pins' design the base look", () => {
    expect(designButtonText({ name: "Regular pins", design: null, base: true })).toEqual({
      label: "Base look",
      ariaLabel: "Make the base look: how the map looks when no designed layer is on",
    });
    expect(designButtonText({ name: "Regular pins", design: { published: true }, base: true })).toEqual({
      label: "Base look",
      ariaLabel: "Open the base look",
    });
  });
});

describe("who a published design reaches", () => {
  it("is the fans who turn its layer on, or everyone for the base look", () => {
    expect(publishScope({ layer: { name: "Food stalls" }, isBase: false })).toBe(
      "Anyone who turns on Food stalls sees it the next time they load the map.",
    );
    expect(publishScope({ layer: null, isBase: true })).toBe(
      "Everyone sees it when no designed layer is on, the next time they load the map.",
    );
    expect(publishScope({ layer: null, isBase: false })).toBe(
      "Everyone who sees this map gets it the next time they load it.",
    );
  });
});
