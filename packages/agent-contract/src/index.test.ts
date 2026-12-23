import { describe, expect, it } from "vitest";

import { isInternalHref, pageArea } from "./index";

describe("which part of the portal a page is", () => {
  it.each([
    ["/pins", "map"],
    ["/pins/manage", "map"],
    ["/stores/abc", "store"],
    ["/posts/new", "posts"],
    ["/events", "events"],
    ["/reports/1", "reports"],
    ["/redeem", "redeem"],
    ["/ai", "ai"],
    ["/settings", "settings"],
    ["/gifts", "other"],
  ] as const)("%s is %s", (path, area) => {
    expect(pageArea(path)).toBe(area);
  });
});

describe("a page link the assistant may open", () => {
  it("is a portal path, never another site or a script", () => {
    expect(isInternalHref("/stores")).toBe(true);
    expect(isInternalHref("/pins?hunt=new")).toBe(true);
    expect(isInternalHref("//evil.com")).toBe(false);
    expect(isInternalHref("https://x")).toBe(false);
    expect(isInternalHref("javascript:alert(1)")).toBe(false);
    expect(isInternalHref("/\\evil.com")).toBe(false);
  });
});
