import { describe, expect, it } from "vitest";

import { findActions } from "../find";

describe("finding the brand's functions by plain words", () => {
  it("puts the store first for store items", () => {
    expect(findActions("store items")[0]?.area).toBe("store");
  });

  it("finds AI credits", () => {
    expect(findActions("ai credits").some((e) => e.area === "ai")).toBe(true);
  });

  it("finds nothing for nonsense", () => {
    expect(findActions("zzz")).toEqual([]);
  });

  it("returns at most eight", () => {
    expect(findActions("items", "store").length).toBeLessThanOrEqual(8);
    expect(findActions("my", undefined, 3).length).toBeLessThanOrEqual(3);
  });

  it("prefers the page the person is on when words tie", () => {
    const onStore = findActions("list", "store");
    expect(onStore[0]?.area).toBe("store");
  });
});
