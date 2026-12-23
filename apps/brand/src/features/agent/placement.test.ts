import { describe, expect, it } from "vitest";

import { chatPlacement } from "./placement";

describe("where the assistant appears", () => {
  it("is mounted by the map itself on the map pages", () => {
    expect(chatPlacement("/pins")).toBeNull();
    expect(chatPlacement("/admin/maps")).toBeNull();
  });

  it("floats over every other brand page", () => {
    expect(chatPlacement("/stores")).toBe("page");
    expect(chatPlacement("/pins/manage")).toBe("page");
    expect(chatPlacement("/ai")).toBe("page");
  });

  it("stays away from onboarding, the map editor and admin pages", () => {
    expect(chatPlacement("/onboarding")).toBeNull();
    expect(chatPlacement("/onboarding/brand")).toBeNull();
    expect(chatPlacement("/pins/editor/abc")).toBeNull();
    expect(chatPlacement("/admin/users")).toBeNull();
  });
});
