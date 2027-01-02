import { describe, expect, it } from "vitest";

import { getVisibleNavGroups, portalView } from "./access-rules";
import { adminNavFor, BRAND_NAV, isActive } from "./nav";

const hrefs = (superAdmin: boolean) =>
  adminNavFor(superAdmin).flatMap((g) => g.items.map((i) => i.href));

describe("the admin menu", () => {
  it("has no hunt review: hunts go live without review (docs/hunts)", () => {
    for (const superAdmin of [true, false]) {
      expect(hrefs(superAdmin)).not.toContain("/admin/hunts");
      expect(hrefs(superAdmin)).toContain("/admin/pins");
    }
  });

  it("has four sections and keeps every admin page", () => {
    expect(adminNavFor(true).map((g) => g.label)).toEqual([
      "Drops",
      "Content",
      "People",
      "Administrative",
    ]);
    expect(hrefs(true)).toHaveLength(24);
  });

  it("names the pages both views have the same", () => {
    const admin = adminNavFor(true).flatMap((g) => g.items);
    const elsewhere: Record<string, string> = { "/pins": "/admin/maps" };
    for (const b of BRAND_NAV.flatMap((g) => g.items)) {
      // Gifts spend the brand's own tokens; AI & credits is the admin's AI usage page.
      if (b.href === "/gifts" || b.href === "/ai") continue;
      const href = elsewhere[b.href] ?? `/admin${b.href}`;
      expect(admin.find((i) => i.href === href)?.label, href).toBe(b.label);
    }
    expect(hrefs(true)).not.toContain("/admin/gifts");
  });

  it("marks one page as the current one", () => {
    const current = (path: string) =>
      adminNavFor(true)
        .flatMap((g) => g.items)
        .filter((i) => isActive(path, i))
        .map((i) => i.label);
    expect(current("/admin/pins")).toEqual(["Pin review"]);
    expect(current("/admin/pins/manage")).toEqual(["Pin management"]);
    expect(current("/admin/embeds/e1")).toEqual(["Embed"]);
    expect(current("/admin/pins/templates/t1")).toEqual(["Templates"]);
    expect(current("/admin/pins/studio")).toEqual(["Pin shapes"]);
  });

  it("only links to admin pages, each once", () => {
    const all = hrefs(true);
    expect(all.every((h) => h.startsWith("/admin/"))).toBe(true);
    expect(new Set(all).size).toBe(all.length);
  });

  it("shows platforms and app releases to Wadzzo admins only", () => {
    expect(hrefs(true)).toEqual(
      expect.arrayContaining(["/admin/platforms", "/admin/app-releases"]),
    );
    expect(hrefs(false)).not.toContain("/admin/platforms");
    expect(hrefs(false)).not.toContain("/admin/app-releases");
  });
});

describe("the creator menu", () => {
  it("has three sections, each page once", () => {
    expect(BRAND_NAV.map((g) => g.label)).toEqual(["Drops", "Content", "Insights"]);
    const all = BRAND_NAV.flatMap((g) => g.items.map((i) => i.href));
    expect(all).toHaveLength(15);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("portalView", () => {
  const both = { isAdmin: true, isApprovedCreator: true };

  it("follows the page for an admin with a brand", () => {
    expect(portalView({ ...both, pathname: "/admin/users", last: "creator" })).toBe("admin");
    expect(portalView({ ...both, pathname: "/pins", last: "admin" })).toBe("creator");
    expect(portalView({ ...both, pathname: "/administrator", last: null })).toBe("creator");
  });

  it("keeps the last view on settings, which both views share", () => {
    expect(portalView({ ...both, pathname: "/settings", last: "admin" })).toBe("admin");
    expect(portalView({ ...both, pathname: "/settings", last: "creator" })).toBe("creator");
    expect(portalView({ ...both, pathname: "/settings", last: null })).toBe("creator");
  });

  it("never changes for someone with only one view", () => {
    const admin = { isAdmin: true, isApprovedCreator: false };
    const brand = { isAdmin: false, isApprovedCreator: true };
    expect(portalView({ ...admin, pathname: "/pins", last: "creator" })).toBe("admin");
    expect(portalView({ ...brand, pathname: "/admin/users", last: "admin" })).toBe("creator");
  });
});

describe("getVisibleNavGroups", () => {
  const base = { isAdmin: true, isApprovedCreator: true, navPermission: true };
  const links = (view: "admin" | "creator") =>
    getVisibleNavGroups({ ...base, view }).flatMap((g) => g.items.map((i) => i.href));

  it("never mixes creator and admin buttons", () => {
    expect(links("admin").every((h) => h.startsWith("/admin/"))).toBe(true);
    expect(links("creator").some((h) => h.startsWith("/admin"))).toBe(false);
  });

  it("gives no admin buttons to someone who isn't an admin", () => {
    const groups = getVisibleNavGroups({ ...base, isAdmin: false, view: "admin" });
    expect(groups.flatMap((g) => g.items).some((i) => i.href.startsWith("/admin"))).toBe(false);
  });

  it("still offers an admin without a brand the way to one", () => {
    const groups = getVisibleNavGroups({
      ...base,
      isApprovedCreator: false,
      view: "admin",
      brandEntry: "join",
    });
    expect(groups.flatMap((g) => g.items.map((i) => i.href))).toContain("/onboarding");
  });
});
