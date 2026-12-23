import { beforeEach, describe, expect, it } from "vitest";

import { pickTrail, useMapPick } from "./map-pick";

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
