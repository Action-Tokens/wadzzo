import { describe, expect, it } from "vitest";

import { editorExitRoute, getPortalLandingRoute } from "../access-rules";

describe("editorExitRoute", () => {
  it("returns to /pins for a brand's own map", () => {
    expect(editorExitRoute({ viaAdmin: false, creatorId: "brand_1" })).toBe("/pins");
  });

  it("returns to /admin/maps with the brand selected when an admin edits a brand's map", () => {
    expect(editorExitRoute({ viaAdmin: true, creatorId: "brand_1" })).toBe(
      "/admin/maps?brand=brand_1",
    );
  });

  it("returns to /admin/platforms when an admin edits a platform map", () => {
    expect(editorExitRoute({ viaAdmin: true, creatorId: null })).toBe("/admin/platforms");
  });
});

describe("getPortalLandingRoute", () => {
  it("sends admins without an approved brand on this platform to /admin/maps", () => {
    expect(getPortalLandingRoute({ isAdmin: true, isApprovedCreator: false })).toBe("/admin/maps");
  });

  it("sends approved brands to /pins", () => {
    expect(getPortalLandingRoute({ isAdmin: true, isApprovedCreator: true })).toBe("/pins");
    expect(getPortalLandingRoute({ isAdmin: false, isApprovedCreator: true })).toBe("/pins");
  });
});
