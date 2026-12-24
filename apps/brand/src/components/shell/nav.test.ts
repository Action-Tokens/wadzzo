import { describe, expect, it } from "vitest";

import { adminNavFor } from "./nav";

describe("the admin menu", () => {
  it("has no hunt review: hunts go live without review (docs/hunts)", () => {
    for (const superAdmin of [true, false]) {
      const hrefs = adminNavFor(superAdmin).items.map((i) => i.href);
      expect(hrefs).not.toContain("/admin/hunts");
      expect(hrefs).toContain("/admin/pins");
    }
  });
});
