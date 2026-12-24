import { describe, expect, it } from "vitest";

import { HUNT_STEPS, huntStepProblems } from "./hunt-steps";
import { addSpot, newDraft, placeStart, type HuntDraft } from "./maker-store";

const at = (n: number) => ({ lat: 38.97 + n / 1000, lng: -76.49 });

/** A draft with the start and `spots` spots placed. */
function placed(spots: number): HuntDraft {
  let d = placeStart(newDraft(), at(0));
  for (let i = 1; i <= spots; i++) d = addSpot(d, at(i));
  return d;
}

describe("the hunt panel's steps", () => {
  it("goes Map, Details, Spots, Reward", () => {
    expect(HUNT_STEPS.map((s) => s.label)).toEqual(["Map", "Details", "Spots", "Reward"]);
  });

  it("asks for the start and 2 spots before leaving the map", () => {
    expect(huntStepProblems(newDraft(), "map", "none")).toEqual([
      "Place the start on the map",
      "Add at least 2 spots",
    ]);
    expect(huntStepProblems(placed(1), "map", "none")).toEqual(["Add at least 2 spots"]);
    expect(huntStepProblems(placed(2), "map", "none")).toEqual([]);
  });

  it("asks for a title on Details", () => {
    expect(huntStepProblems({ ...placed(2), title: "  " }, "details", "none")).toEqual([
      "Add a title",
    ]);
    expect(huntStepProblems({ ...placed(2), title: "Silver Key" }, "details", "none")).toEqual([]);
  });

  it("asks for an end after the start on Details", () => {
    const d = { ...placed(2), title: "Silver Key" };
    expect(huntStepProblems({ ...d, endDate: d.startDate }, "details", "none")).toEqual([
      "The end must be after the start",
    ]);
  });

  it("needs nothing on Spots", () => {
    expect(huntStepProblems(placed(2), "spots", "none")).toEqual([]);
  });

  it("lets a hunt have no reward", () => {
    expect(huntStepProblems(placed(2), "reward", "none")).toEqual([]);
  });

  it("asks for an item when the reward comes from the store", () => {
    expect(huntStepProblems(placed(2), "reward", "store")).toEqual(["Pick an item"]);
    const withItem = { ...placed(2), reward: { assetId: 1, limit: 10 } };
    expect(huntStepProblems(withItem, "reward", "store")).toEqual([]);
  });

  it("asks to create the uploaded item first", () => {
    expect(huntStepProblems(placed(2), "reward", "upload")).toEqual(["Create the item first"]);
  });
});
