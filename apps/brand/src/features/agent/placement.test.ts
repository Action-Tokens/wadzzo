import { describe, expect, it } from "vitest";

import { chatPlacement, mapPageFor } from "./placement";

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

describe("the map a chat card uses (tap the map, a new hunt)", () => {
  it("stays on the map it is on: the brand's own, or an admin's acting for a brand", () => {
    expect(mapPageFor("/pins")).toBeNull();
    expect(mapPageFor("/admin/maps")).toBeNull();
  });

  it("opens the brand's map from any other page", () => {
    expect(mapPageFor("/stores")).toBe("/pins");
    expect(mapPageFor("/pins/manage")).toBe("/pins");
  });
});
