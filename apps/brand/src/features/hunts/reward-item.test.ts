import { describe, expect, it } from "vitest";

import { rewardItemCode, rewardItemInput } from "./reward-item";

describe("a reward item made in the hunt's reward step", () => {
  it("gets a short code of letters from its name, at most 12", () => {
    expect(rewardItemCode("Silver Key Hunt reward")).toBe("SILVERKEYHUN");
  });

  it("falls back to REWARD when the name has no letters", () => {
    expect(rewardItemCode("🎉 2026")).toBe("REWARD");
  });

  it("makes a short name long enough (codes need 4 letters)", () => {
    expect(rewardItemCode("Key")).toBe("KEYREWARD");
  });

  it("is free, not for sale, minted when claimed, and limited to the claims", () => {
    const input = rewardItemInput(
      {
        name: " Golden ticket ",
        code: "goldtix",
        mediaType: "VIDEO",
        mediaUrl: "https://bucket/v.mp4",
        thumbnail: "https://bucket/t.jpg",
      },
      50,
    );
    expect(input).toMatchObject({
      name: "Golden ticket",
      code: "GOLDTIX",
      mediaType: "VIDEO",
      price: 0,
      priceUSD: 0,
      royaltyPercent: 0,
      mintNow: 0,
      limit: 50,
      access: "notForSale",
    });
  });
});
