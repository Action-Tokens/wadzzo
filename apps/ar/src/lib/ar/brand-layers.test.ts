import { describe, expect, it } from "vitest";

import {
  allOn,
  BRAND_DEFAULT_VIEW,
  brandLayerChips,
  brandLayerShow,
  toggleInView,
} from "./brand-layers";
import { fanLayerDesigns } from "./layer-designs";

const food = { id: "food", name: "Food", icon: "Utensils", color: "#f00" };
const parks = { id: "parks", name: "Parks", icon: "Trees", color: "#0f0" };
const pins = [{ layer: food }, { layer: parks }, { layer: food }, { layer: null }, {}];
const design = { id: "d-parks", version: 3, has3d: false };

describe("a brand page's layer switches", () => {
  it("lists the brand's layers from its drops, with counts, designs and the server's order", () => {
    const { chips, regularCount } = brandLayerChips(pins, [
      { id: "parks", design },
      { id: "food", design: null },
    ]);
    expect(chips.map((c) => [c.id, c.count, c.design?.id ?? null])).toEqual([
      ["parks", 1, "d-parks"],
      ["food", 2, null],
    ]);
    expect(regularCount).toBe(2);
  });

  it("falls back to name order, without designs, when the server lists none", () => {
    const { chips } = brandLayerChips(pins, []);
    expect(chips.map((c) => c.id)).toEqual(["food", "parks"]);
    expect(chips.every((c) => c.design === null)).toBe(true);
  });

  it("opens on regular drops with every layer off, as the fan map", () => {
    const { chips } = brandLayerChips(pins, []);
    expect(BRAND_DEFAULT_VIEW).toEqual({ regular: true, layers: [] });
    expect(brandLayerShow(BRAND_DEFAULT_VIEW, chips, true)).toEqual({ regular: true, ids: [] });
    // A brand with no layers: every drop, the same request as without the sheet.
    expect(brandLayerShow(BRAND_DEFAULT_VIEW, [], true)).toBeUndefined();
  });

  it("asks the server for every drop once everything is on", () => {
    const { chips } = brandLayerChips(pins, []);
    const view = allOn(chips);
    expect(view).toEqual({ regular: true, layers: ["food", "parks"] });
    expect(brandLayerShow(view, chips, true)).toBeUndefined();
    expect(toggleInView(BRAND_DEFAULT_VIEW, "food")).toEqual({ regular: true, layers: ["food"] });
  });

  it("asks only for what's on once a switch is off", () => {
    const { chips } = brandLayerChips(pins, []);
    const view = toggleInView(allOn(chips), "food");
    expect(brandLayerShow(view, chips, true)).toEqual({ regular: true, ids: ["parks"] });
    expect(brandLayerShow({ ...allOn(chips), regular: false }, chips, true)).toEqual({
      regular: false,
      ids: ["food", "parks"],
    });
    // A brand with no regular drops: the regular flag doesn't matter.
    expect(brandLayerShow({ ...allOn(chips), regular: false }, chips, false)).toBeUndefined();
  });

  it("a layer turned back on goes last, so its design becomes the look", () => {
    const { chips } = brandLayerChips(pins, [
      { id: "food", design: { id: "d-food", version: 1, has3d: true } },
      { id: "parks", design },
    ]);
    const start = allOn(chips);
    expect(fanLayerDesigns(start, chips, null).look?.id).toBe("d-parks");
    const again = toggleInView(toggleInView(start, "food"), "food");
    expect(again.layers).toEqual(["parks", "food"]);
    expect(fanLayerDesigns(again, chips, null).look?.id).toBe("d-food");
    expect(fanLayerDesigns(again, chips, null).overlays.map((o) => o.id)).toEqual(["d-parks"]);
  });
});
