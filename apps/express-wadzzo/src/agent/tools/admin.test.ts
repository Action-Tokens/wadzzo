import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db", () => ({ db: {} }));

import { agentTools } from "./index";

describe("the tools an admin acting for a brand is offered", () => {
  const names = (engine: boolean, admin: boolean) =>
    agentTools(engine, { admin }).map((t) => t.name);

  it("has the brand's portal functions, done here on cards", () => {
    expect(names(true, true)).toEqual(expect.arrayContaining(["find_actions", "run_action"]));
  });

  it("never sends the admin to a portal page: those pages are the admin's own", () => {
    expect(names(true, true)).not.toContain("open_page");
    expect(names(true, false)).toContain("open_page");
  });
});
