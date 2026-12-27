import { describe, expect, it } from "vitest";

import { collectGameLabel, PIN_GAME_IDS, resolvePinGame } from "@wadzzo/ar-core/ar/games";

describe("collect games", () => {
  it("a pin with nothing picked, or a game that is gone, has no game", () => {
    for (const choice of [null, undefined, "", "removed-game"])
      expect(resolvePinGame(choice, "pin-1")).toBeNull();
  });

  it("a picked game is the one played, with its button text", () => {
    expect(resolvePinGame("safe", "pin-1")).toEqual({
      id: "safe",
      name: "Safe cracker",
      verb: "Crack the safe",
    });
  });

  it("surprise me: the same game for a pin every time, and every game gets used", () => {
    const ids = Array.from({ length: 4500 }, (_, i) => `pin-${i}`);
    const games = ids.map((id) => resolvePinGame("surprise", id)?.id);
    expect(ids.map((id) => resolvePinGame("surprise", id)?.id)).toEqual(games);
    for (const id of PIN_GAME_IDS) expect(games.filter((g) => g === id).length).toBeGreaterThan(50);
  });

  it("names the choice for the portal", () => {
    expect(collectGameLabel(null)).toBe("Tap to collect");
    expect(collectGameLabel("surprise")).toBe("Surprise me");
    expect(collectGameLabel("plinko")).toBe("Peg drop");
  });
});
