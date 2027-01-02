import { describe, expect, it, vi } from "vitest";

vi.mock("~/utils/api", () => ({ api: {} }));

import { pickedBrands, pickLabel, pickOf } from "./admin-brands";

const all = ["a", "b", "c"].map((id) => ({ id }));
const ids = (list: { id: string }[]) => list.map((b) => b.id);

describe("the brands an admin works on", () => {
  it("starts with the first brand", () => {
    expect(ids(pickedBrands(all, []))).toEqual(["a"]);
    expect(pickedBrands([], [])).toEqual([]);
  });

  it("keeps the list's order, and drops brands that are gone", () => {
    expect(ids(pickedBrands(all, ["c", "gone", "a"]))).toEqual(["a", "c"]);
    expect(ids(pickedBrands(all, ["gone"]))).toEqual(["a"]);
  });

  it("keeps 'all' as all, so a new brand is in it too", () => {
    expect(pickOf(all, new Set(["a", "b", "c"]))).toBe("all");
    expect(ids(pickedBrands([...all, { id: "new" }], "all"))).toEqual(["a", "b", "c", "new"]);
    expect(pickOf(all, new Set(["b"]))).toEqual(["b"]);
    expect(pickOf([{ id: "only" }], new Set(["only"]))).toEqual(["only"]);
  });

  it("names one or two, and counts more", () => {
    expect(pickLabel(["Wadzzo"], 9)).toBe("Wadzzo");
    expect(pickLabel(["Wadzzo", "Clinton"], 9)).toBe("Wadzzo, Clinton");
    expect(pickLabel(["A", "B", "C"], 9)).toBe("3 brands");
    expect(pickLabel(["A", "B", "C"], 3)).toBe("All 3 brands");
  });
});
