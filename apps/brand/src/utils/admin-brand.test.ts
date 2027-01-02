import { describe, expect, it } from "vitest";

import { adminHref } from "./admin-brand";

describe("a brand page's links in the Admin view", () => {
  it("keeps pages under /admin, with their query", () => {
    expect(adminHref("/events")).toBe("/admin/events");
    expect(adminHref("/events?tab=announcements")).toBe("/admin/events?tab=announcements");
    expect(adminHref("/pins/templates/t1")).toBe("/admin/pins/templates/t1");
  });

  it("makes pins and hotspots on the admin map, for that brand only", () => {
    expect(adminHref("/pins", "b1")).toBe("/admin/maps");
    expect(adminHref("/pins/new", "b1")).toBe("/admin/maps?brand=b1&new=pin");
    expect(adminHref("/pins/new?template=t1", "b1")).toBe(
      "/admin/maps?brand=b1&new=pin&template=t1",
    );
    expect(adminHref("/pins/hotspots/new", "b1")).toBe("/admin/maps?brand=b1&draw=1");
    expect(adminHref("/pins/hotspots/new?template=t1")).toBe("/admin/maps?new=hotspot&template=t1");
    expect(adminHref("/pins?draw=1&template=t1")).toBe("/admin/maps?draw=1&template=t1");
  });
});
