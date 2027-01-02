import { describe, expect, it } from "vitest";

import { groundAhead, type Look, type Seek, seek, startSeek } from "@wadzzo/ar-core/ar/seek";

function hold(s: Seek, look: Look, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) s = seek(s, look, 1 / 60);
  return s;
}
const ahead: Look = { aside: 3, distance: 40, down: 0 };

describe("finding where to dig", () => {
  it("needs the fan to turn to the area, and to stay on it", () => {
    expect(hold(startSeek(), { ...ahead, aside: 90 }, 5).stage).toBe("find");
    expect(hold(startSeek(), ahead, 0.2).stage).toBe("find");
    expect(hold(startSeek(), ahead, 0.8).stage).toBe("ground");
  });
  it("then needs the phone pointed at the ground", () => {
    const found = hold(startSeek(), ahead, 0.7);
    expect(hold(found, ahead, 5).stage).toBe("ground");
    expect(hold(found, { ...ahead, down: 45 }, 0.8).stage).toBe("dig");
  });
  it("counts the area as found right at the spot, whichever way one faces", () => {
    expect(hold(startSeek(), { aside: 170, distance: 5, down: 0 }, 0.8).stage).toBe("ground");
  });
  it("starts over after turning away, but not once the shovel is in", () => {
    const found = hold(startSeek(), ahead, 0.7);
    const away: Look = { ...ahead, aside: 150 };
    expect(hold(found, away, 0.5).stage).toBe("ground");
    expect(hold(found, away, 2).stage).toBe("find");
    expect(hold(hold(found, { ...ahead, down: 50 }, 1), away, 5).stage).toBe("dig");
  });
  it("skips the ground on a phone that can't tell where it points", () => {
    expect(hold(startSeek(), { ...ahead, down: null }, 1.4).stage).toBe("dig");
  });
  it("puts the shovel where one looks, within reach", () => {
    expect(groundAhead(1.6, 45)).toBeCloseTo(1.6);
    expect(groundAhead(1.6, 5)).toBe(2.6);
    expect(groundAhead(1.6, 85)).toBe(1.2);
  });
});
