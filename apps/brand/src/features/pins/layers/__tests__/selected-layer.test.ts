import { describe, expect, it, vi } from "vitest";

vi.mock("~/utils/api", () => ({ api: {} }));

const { onSelectedLayer, REGULAR, useSelectedLayer } = await import("../selected-layer");

describe("which drops the brand map shows (docs/layers)", () => {
  it("shows the picked layer, and the others switched on with their eye", () => {
    expect(onSelectedLayer("L1", "L1")).toBe(true);
    expect(onSelectedLayer("L2", "L1")).toBe(false);
    expect(onSelectedLayer("L2", "L1", ["L2"])).toBe(true);
    expect(onSelectedLayer(null, "L1", [REGULAR])).toBe(true);
  });

  it("hides the picked layer when its own eye is off, No layer's regular pins included", () => {
    expect(onSelectedLayer(null, null, [], true)).toBe(false);
    expect(onSelectedLayer(undefined, null, [], true)).toBe(false);
    expect(onSelectedLayer("L1", "L1", [], true)).toBe(false);
    // Other layers keep their own eye.
    expect(onSelectedLayer("L2", null, ["L2"], true)).toBe(true);
  });

  it("shows a layer again when it's picked", () => {
    const s = useSelectedLayer.getState();
    s.togglePickedHidden();
    expect(useSelectedLayer.getState().pickedHidden).toBe(true);
    s.set("L1");
    expect(useSelectedLayer.getState().pickedHidden).toBe(false);
  });
});
