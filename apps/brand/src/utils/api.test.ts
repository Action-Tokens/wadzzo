import { describe, expect, it } from "vitest";

import { KEEP_PAGE, refreshesAll } from "./api";

describe("refreshing the page's data after a change", () => {
  it("happens after every change, as the portal always did", () => {
    expect(refreshesAll({})).toBe(true);
    expect(refreshesAll(undefined)).toBe(true);
  });

  it("is skipped for a change that alters nothing on the page (a chat message)", () => {
    expect(refreshesAll(KEEP_PAGE)).toBe(false);
  });
});
