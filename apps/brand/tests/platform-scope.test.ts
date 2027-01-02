import { describe, expect, it } from "vitest";

import { getVisibleNavGroups } from "../src/components/shell/access-rules";
import {
  assertInPlatformScope,
  brandWorksOnPlatform,
  canAdminPlatform,
  isInPlatformScope,
  platformScope,
  relationScope,
} from "@wadzzo/platform/scope";

const wadzzo = { platform: { id: "wadzzo", isRoot: true } };
const clinton = { platform: { id: "clintoncounty", isRoot: false } };

describe("platformScope", () => {
  it("lets the root platform see every platform", () => {
    expect(platformScope(wadzzo)).toEqual({});
  });

  it("narrows the root platform to one platform when filtered", () => {
    expect(platformScope(wadzzo, "clintoncounty")).toEqual({
      platformId: "clintoncounty",
    });
  });

  it("limits a sub-platform to its own rows, ignoring any filter", () => {
    expect(platformScope(clinton)).toEqual({ platformId: "clintoncounty" });
    expect(platformScope(clinton, "wadzzo")).toEqual({
      platformId: "clintoncounty",
    });
  });

  it("leaves optional relations unfiltered when unscoped", () => {
    expect(relationScope(wadzzo)).toBeUndefined();
    expect(relationScope(clinton)).toEqual({ platformId: "clintoncounty" });
  });
});

describe("inPlatformScope", () => {
  it("lets the root platform reach any row", () => {
    expect(isInPlatformScope(wadzzo, "clintoncounty")).toBe(true);
  });

  it("keeps a sub-platform out of other platforms' rows", () => {
    expect(isInPlatformScope(clinton, "clintoncounty")).toBe(true);
    expect(isInPlatformScope(clinton, "wadzzo")).toBe(false);
    expect(() => assertInPlatformScope(clinton, "wadzzo")).toThrow();
  });
});

describe("canAdminPlatform", () => {
  const wadzzoAdmin = { platformId: "wadzzo", platform: { isRoot: true } };
  const clintonAdmin = {
    platformId: "clintoncounty",
    platform: { isRoot: false },
  };

  it("lets Wadzzo admins manage every platform's panel", () => {
    expect(canAdminPlatform(wadzzoAdmin, wadzzo.platform)).toBe(true);
    expect(canAdminPlatform(wadzzoAdmin, clinton.platform)).toBe(true);
  });

  it("keeps a sub-platform's admins on their own panel", () => {
    expect(canAdminPlatform(clintonAdmin, clinton.platform)).toBe(true);
    expect(canAdminPlatform(clintonAdmin, wadzzo.platform)).toBe(false);
  });
});

describe("brandWorksOnPlatform", () => {
  it("lets a brand work on its own platform's portal", () => {
    expect(brandWorksOnPlatform(clinton.platform, "clintoncounty")).toBe(true);
    expect(brandWorksOnPlatform(wadzzo.platform, "wadzzo")).toBe(true);
  });

  it("lets any platform's brand work on the root (Wadzzo) portal", () => {
    expect(brandWorksOnPlatform(wadzzo.platform, "clintoncounty")).toBe(true);
  });

  it("keeps a Wadzzo brand off a partner platform's portal", () => {
    expect(brandWorksOnPlatform(clinton.platform, "wadzzo")).toBe(false);
  });
});

describe("admin nav", () => {
  const adminItems = (isSuperAdmin: boolean) =>
    getVisibleNavGroups({
      view: "admin",
      isAdmin: true,
      isApprovedCreator: false,
      navPermission: false,
      isSuperAdmin,
    })
      .flatMap((g) => g.items)
      .map((i) => i.href);

  it("shows platform management and app releases only to Wadzzo admins on Wadzzo's portal", () => {
    for (const href of ["/admin/platforms", "/admin/app-releases"]) {
      expect(adminItems(true)).toContain(href);
      expect(adminItems(false)).not.toContain(href);
    }
  });

  it("keeps the everyday admin pages, the audit log and holidays for every admin", () => {
    expect(adminItems(false)).toEqual(
      expect.arrayContaining([
        "/admin/creators",
        "/admin/users",
        "/admin/pins",
        "/admin/audit",
        "/admin/holidays",
      ]),
    );
  });
});
