import { describe, expect, it } from "vitest";

import { canOpenStep, justOpened, progressText, stepNav } from "./steps";

const S = [
  { id: "details", label: "Details" },
  { id: "look", label: "Look" },
  { id: "collect", label: "Collect" },
  { id: "schedule", label: "Schedule" },
];

describe("panel steps", () => {
  it("knows where it is and what is before and after", () => {
    expect(stepNav(S, "look")).toEqual({
      index: 1,
      total: 4,
      label: "Look",
      prev: "details",
      next: "collect",
      isFirst: false,
      isLast: false,
    });
  });

  it("has nothing after the last step", () => {
    const last = stepNav(S, "schedule");
    expect(last.isLast).toBe(true);
    expect(last.next).toBeNull();
  });

  it("says the step in words", () => {
    expect(progressText(S, "look")).toBe("Step 2 of 4 · Look");
  });

  it("falls back to the first step for an id it doesn't know", () => {
    expect(stepNav(S, "nope")).toMatchObject({ index: 0, isFirst: true, label: "Details" });
  });

  it("opens only steps already reached", () => {
    expect(canOpenStep(S, "collect", "look")).toBe(true);
    expect(canOpenStep(S, "look", "schedule")).toBe(false);
  });
});

describe("a click that lands just after a step opened", () => {
  it("is ignored for half a second, so a double-click on Next never presses Create", () => {
    expect(justOpened(1_000, 1_200)).toBe(true);
    expect(justOpened(1_000, 1_499)).toBe(true);
    expect(justOpened(1_000, 1_500)).toBe(false);
    expect(justOpened(null, 1_200)).toBe(false);
  });
});
