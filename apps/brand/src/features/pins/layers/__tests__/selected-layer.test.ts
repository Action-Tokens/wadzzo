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

describe("the order layers were turned on (layer designs)", () => {
  const order = () => useSelectedLayer.getState().order;

  it("starts with the regular map on", () => {
    useSelectedLayer.getState().reset();
    expect(order()).toEqual([REGULAR]);
  });

  it("turning a layer on puts it last; turning it off takes it out", () => {
    const s = useSelectedLayer.getState();
    s.reset();
    s.set("L1");
    s.toggleShown("L2");
    expect(order()).toEqual(["L1", "L2"]);
    s.toggleShown("L2");
    expect(order()).toEqual(["L1"]);
  });

  it("picking a layer puts it last; the one left goes off unless its eye is on", () => {
    const s = useSelectedLayer.getState();
    s.reset();
    s.set("L1");
    s.toggleShown("L2");
    s.set("L2");
    expect(order()).toEqual(["L2"]);
    // L2's eye is still on, so L2 stays on when L3 is picked.
    s.toggleShown("L3");
    s.set("L3");
    expect(order()).toEqual(["L2", "L3"]);
  });

  it("hiding the picked layer takes it out; showing it again puts it last", () => {
    const s = useSelectedLayer.getState();
    s.reset();
    s.set("L1");
    s.toggleShown("L2");
    s.togglePickedHidden();
    expect(order()).toEqual(["L2"]);
    s.togglePickedHidden();
    expect(order()).toEqual(["L2", "L1"]);
  });
});
