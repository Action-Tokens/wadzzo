import { beforeEach, describe, expect, it } from "vitest";

import { addSpot, newDraft, toInput, useHuntMaker } from "./maker-store";
import { firstTool, tapHuntMap, useMakerTool } from "./maker-tool";

const at = (n: number) => ({ lat: 10 + n / 1000, lng: 20 + n / 1000 });
const draft = () => useHuntMaker.getState().draft;

describe("a click on the /pins map while the hunt card is open", () => {
  beforeEach(() => {
    useHuntMaker.getState().open(newDraft(), { status: "DRAFT" }, "test");
    useMakerTool.getState().setTool("spot");
  });

  it("makes every tap a spot, in order, the newest picked: 3 taps are 3 spots, nothing extra", () => {
    tapHuntMap(at(0));
    tapHuntMap(at(1));
    tapHuntMap(at(2));
    expect(draft().spots.map(({ lat, lng }) => ({ lat, lng }))).toEqual([at(0), at(1), at(2)]);
    expect(useHuntMaker.getState().picked).toEqual({ kind: "spot", index: 2 });
    // Spot 1 is where fans begin; the last spot is the end.
    expect(toInput(draft(), {}).map.start).toEqual(at(0));
  });

  it("places a drawing with a drawing tool", () => {
    useMakerTool.getState().setTool("ship");
    tapHuntMap(at(5));
    expect(draft().drawings).toEqual([{ kind: "ship", at: at(5) }]);
    expect(draft().spots).toEqual([]);
  });

  it("only lets go of what is picked with the Move tool", () => {
    tapHuntMap(at(0));
    useMakerTool.getState().setTool("move");
    tapHuntMap(at(1));
    expect(draft().spots).toHaveLength(1);
    expect(useHuntMaker.getState().picked).toBeNull();
  });

  it("changes nothing on a live or ended hunt", () => {
    for (const status of ["LIVE", "ENDED"] as const) {
      useHuntMaker.getState().open(newDraft(), { status }, `test-${status}`);
      tapHuntMap(at(0));
      expect(draft().spots).toEqual([]);
    }
  });

  it("does nothing before the hunt has loaded", () => {
    useHuntMaker.setState({ page: null });
    tapHuntMap(at(0));
    expect(draft().spots).toEqual([]);
  });
});

describe("firstTool", () => {
  it("starts on Add spot for a new hunt and on Move for one with spots or locked", () => {
    expect(firstTool(newDraft(), "DRAFT")).toBe("spot");
    expect(firstTool(addSpot(newDraft(), at(1)), "DRAFT")).toBe("move");
    expect(firstTool(newDraft(), "LIVE")).toBe("move");
  });
});
