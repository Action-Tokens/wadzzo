import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ db: {} }));
vi.mock("@wadzzo/jobs", () => ({ setJobProgress: vi.fn() }));

import { validatePayload } from "./agent";

const base = { conversationId: "c1", creatorId: "b1", platformId: "wadzzo" };

describe("the chat job the brand app queued", () => {
  it("keeps the page, layer, portal-functions switch and wallet type", () => {
    expect(
      validatePayload({
        ...base,
        page: "/stores",
        layerId: "l1",
        engine: true,
        walletType: "albedo",
      }),
    ).toMatchObject({ page: "/stores", layerId: "l1", engine: true, walletType: "albedo" });
  });

  it("keeps Regular drops (no layer) apart from a job that didn't say", () => {
    expect(validatePayload({ ...base, layerId: null }).layerId).toBeNull();
    expect(validatePayload(base).layerId).toBeUndefined();
  });

  it("turns the portal functions on only for a real yes, and drops wrong types", () => {
    const p = validatePayload({ ...base, engine: "true", page: 5, layerId: 7, walletType: {} });
    expect(p.engine).toBe(false);
    expect(p.page).toBeUndefined();
    expect(p.layerId).toBeUndefined();
    expect(p.walletType).toBeUndefined();
  });

  it("keeps whether an admin is chatting for the brand, only on a real yes", () => {
    expect(validatePayload({ ...base, admin: true }).admin).toBe(true);
    expect(validatePayload({ ...base, admin: "yes" }).admin).toBe(false);
    expect(validatePayload(base).admin).toBe(false);
  });
});
