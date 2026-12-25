import { beforeEach, describe, expect, it } from "vitest";

import { addSpot, newDraft, useHuntMaker } from "~/features/hunts/maker-store";
import { useMakerTool } from "~/features/hunts/maker-tool";

import { handHuntSpots, placeHandedSpots } from "./hunt-handoff";

const a = { lat: 1, lng: 1 };
const b = { lat: 2, lng: 2 };
const c = { lat: 3, lng: 3 };

beforeEach(() => {
  handHuntSpots(null);
  useMakerTool.getState().setTool("move");
  useHuntMaker.getState().open(newDraft(), { status: "DRAFT" }, "new");
});

describe("the places tapped for the assistant go into a new hunt", () => {
  it("every place is a spot, in order: 3 places are 3 spots, spot 1 the start", () => {
    handHuntSpots([a, b, c]);
    expect(placeHandedSpots()).toBe(true);
    const d = useHuntMaker.getState().draft;
    expect(d.spots.map((s) => ({ lat: s.lat, lng: s.lng }))).toEqual([a, b, c]);
  });

  it("only once", () => {
    handHuntSpots([a, b]);
    placeHandedSpots();
    expect(placeHandedSpots()).toBe(false);
    expect(useHuntMaker.getState().draft.spots).toHaveLength(2);
  });

  it("never into a hunt that already has places", () => {
    useHuntMaker.getState().change((d) => addSpot(d, c));
    handHuntSpots([a, b]);
    expect(placeHandedSpots()).toBe(false);
    expect(useHuntMaker.getState().draft.spots.map((s) => ({ lat: s.lat, lng: s.lng }))).toEqual([c]);
  });

  it("waits until the hunt maker is open", () => {
    useHuntMaker.setState({ page: null });
    handHuntSpots([a, b]);
    expect(placeHandedSpots()).toBe(false);
    useHuntMaker.getState().open(newDraft(), { status: "DRAFT" }, "new");
    expect(placeHandedSpots()).toBe(true);
  });
});
