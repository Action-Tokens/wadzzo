import { describe, expect, it } from "vitest";

import { aimedOf, hidingIt, nextBehind, pinsUnder, stackCount } from "@wadzzo/ar-core/ar/stack";

const north = { position: [0, 0, 0], forward: [0, 0, -1] };
const pin = (id: string, x: number, z: number) => ({ id, position: [x, 0, z], radius: 2.7 });

describe("pins behind each other in AR", () => {
  it("lists the ones in line, nearest first, and starts at the front", () => {
    const under = pinsUnder(north, [pin("far", 0, -60), pin("near", 0, -10), pin("mid", 0.5, -30)]);
    expect(under.map((u) => u.id)).toEqual(["near", "mid", "far"]);
    expect(aimedOf(under)).toBe("near");
  });

  it("steps to every pin on one spot, then back to the first", () => {
    const under = pinsUnder(
      north,
      Array.from({ length: 8 }, (_, i) => pin(`p${i}`, 0, -20)),
    );
    const front = aimedOf(under)!;
    const seen = new Set([front]);
    const visited = [front];
    // Pins on one spot swap places from one moment to the next.
    for (let i = 0; i < 7; i++)
      visited.push(nextBehind(i % 2 ? under : [...under].reverse(), seen)!);
    expect(new Set(visited).size).toBe(8);
    expect(stackCount(under, visited[7]!, seen)).toEqual({ at: 8, of: 8 });
    expect(nextBehind(under, seen)).toBe(front);
    expect(stackCount(under, front, seen)).toEqual({ at: 1, of: 8 });
  });

  it("keeps the chosen pin while it's under the crosshair", () => {
    const pins = [pin("front", 0, -10), pin("back", 0, -30)];
    expect(aimedOf(pinsUnder(north, pins), "back")).toBe("back");
    expect(aimedOf(pinsUnder({ ...north, forward: [1, 0, 0] }, pins), "back")).toBeNull();
  });

  it("sets aside only what covers the chosen pin", () => {
    const under = pinsUnder(north, [pin("a", 0, -10), pin("b", 0, -30), pin("c", 0, -60)]);
    expect(hidingIt(under, "b")).toEqual(["a"]);
    expect(hidingIt(under, "a")).toEqual([]);
  });

  it("a back pin that shows beside the front one is aimed at directly", () => {
    const pins = [pin("front", -4, -10), pin("back", 1, -30)];
    expect(aimedOf(pinsUnder(north, pins))).toBe("back");
  });

  it("a tiny far pin can be aimed at nearly, the closest to the middle winning", () => {
    const pins = [pin("a", 6, -150), pin("b", 3.5, -160)];
    expect(aimedOf(pinsUnder(north, pins))).toBe("b");
  });

  it("ignores a pin right behind the fan", () => {
    expect(pinsUnder(north, [pin("behind", 0, 1)])).toEqual([]);
  });
});
