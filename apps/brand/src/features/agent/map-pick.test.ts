import { beforeEach, describe, expect, it } from "vitest";

import { madeHunt, mapAfter, pickTrail, shownTrail, useMapPick } from "./map-pick";

const p = (n: number) => ({ lat: n, lng: n });
const pick = () => useMapPick.getState();

beforeEach(() => pick().cancel());

describe("tapping places on the map for the assistant", () => {
  it("keeps no more taps than asked for", () => {
    pick().start("b", 2);
    pick().add(p(1));
    pick().add(p(2));
    pick().add(p(3));
    expect(pick().points).toEqual([p(1), p(2)]);
  });

  it("joins a hunt's taps into a trail, in order", () => {
    pick().start("b", 3, { messageId: "m", question: "q", trail: true });
    pick().add(p(1));
    expect(pickTrail(pick())).toBeNull();
    pick().add(p(2));
    expect(pickTrail(pick())).toEqual([
      [1, 1],
      [2, 2],
    ]);
    pick().start("b", 3, { messageId: "m", question: "Where do the pins go?" });
    pick().add(p(1));
    pick().add(p(2));
    expect(pickTrail(pick())).toBeNull();
  });

  it("can undo the last tap", () => {
    pick().start("b", 3);
    pick().add(p(1));
    pick().add(p(2));
    pick().undo();
    expect(pick().points).toEqual([p(1)]);
  });

  it("hands over the taps once and stops", () => {
    pick().start("b", 2);
    pick().add(p(1));
    expect(pick().finish()).toEqual([p(1)]);
    expect(pick().active).toBeNull();
    expect(pick().finish()).toEqual([]);
  });

  it("ignores taps when not picking", () => {
    pick().add(p(1));
    expect(pick().points).toEqual([]);
  });

  it("can be cancelled", () => {
    pick().start("b", 2);
    pick().add(p(1));
    pick().cancel();
    expect(pick().active).toBeNull();
    expect(pick().points).toEqual([]);
  });
});

describe("a hunt card's trail on the map", () => {
  const m = (n: number) => ({ id: String(n), lat: n, lng: n * 2, title: "", kind: "pin" as const });

  it("joins its stops in order", () => {
    expect(shownTrail({ trail: true, markers: [m(1), m(2), m(3)] })).toEqual([
      [2, 1],
      [4, 2],
      [6, 3],
    ]);
  });

  it("is none for other cards, or a single stop", () => {
    expect(shownTrail({ trail: false, markers: [m(1), m(2)] })).toBeNull();
    expect(shownTrail({ trail: true, markers: [m(1)] })).toBeNull();
  });
});

describe("the chat's places on the map", () => {
  it("shows the newest answer's places", () => {
    expect(mapAfter({ before: "a", now: "a", hasPlaces: true })).toBe("show");
    expect(mapAfter({ before: "a", now: "b", hasPlaces: true })).toBe("show");
  });

  it("keeps the places shown while the same chat goes on", () => {
    expect(mapAfter({ before: "a", now: "a", hasPlaces: false })).toBe("keep");
  });

  it("clears another chat's places (a new chat, or a past one)", () => {
    expect(mapAfter({ before: "a", now: null, hasPlaces: false })).toBe("clear");
    expect(mapAfter({ before: "a", now: "b", hasPlaces: false })).toBe("clear");
  });
});

describe("a hunt card once its hunt is made", () => {
  const card = { kind: "proposal", actionId: "x", action: { type: "create_hunt" } } as never;

  it("leaves the map to the saved hunt (drawn with every hunt)", () => {
    expect(madeHunt(card, { x: { status: "done" } })).toBe(true);
  });

  it("is still the chat's preview until then, and other cards are their own", () => {
    expect(madeHunt(card, {})).toBe(false);
    expect(madeHunt(card, { x: { status: "pending" } })).toBe(false);
    const pins = { kind: "proposal", actionId: "y", action: { type: "create_pins" } } as never;
    expect(madeHunt(pins, { y: { status: "done" } })).toBe(false);
  });
});
