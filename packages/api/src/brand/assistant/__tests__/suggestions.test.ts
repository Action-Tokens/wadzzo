import { describe, expect, it } from "vitest";

import { suggestionsFor } from "../suggestions";

describe("starter questions", () => {
  it("are about the store on the store page", () => {
    expect(suggestionsFor("/stores", "Plattsburgh").join(" ")).toMatch(/item/i);
  });

  it("are about the map on the map page, with the home area", () => {
    const s = suggestionsFor("/pins", "Plattsburgh");
    expect(s.join(" ")).toContain("Plattsburgh");
    expect(s.join(" ")).toMatch(/pin/i);
  });

  it("are four, everywhere", () => {
    for (const page of [
      "/stores",
      "/pins",
      "/posts",
      "/events",
      "/reports",
      "/redeem",
      "/ai",
      "/settings",
      "/x",
      undefined,
    ])
      expect(suggestionsFor(page, "my area"), String(page)).toHaveLength(4);
  });
});
