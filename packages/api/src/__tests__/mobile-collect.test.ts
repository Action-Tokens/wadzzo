import { describe, expect, it, vi } from "vitest";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn(), authorizeCredentials: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
vi.mock("../env", () => ({ env: { PLATFORM_SLUG: "wadzzo" } }));

import { matchRoute } from "../ar/mobile/routes";

/** POST /pins/:id/collect (docs 02-api): the fan's units reach the "too far" message. */
describe("mobile /pins/:id/collect", () => {
  const call = async (body: unknown) => {
    const collect = vi.fn(async (_input: Record<string, unknown>) => ({ ok: true }));
    const m = matchRoute("POST", "/pins/L1/collect");
    if (!m || typeof m === "string") throw new Error("no collect route");
    await m.route.handler({
      req: new Request("http://x/api/mobile/v1/pins/L1/collect", { method: "POST" }),
      params: m.params,
      query: {},
      body,
      caller: { pins: { collect } } as never,
      session: { user: { id: "u-units-test" } } as never,
    });
    return collect.mock.calls[0]![0];
  };

  it("passes the fan's units through", async () => {
    expect((await call({ lat: 1, lng: 2, units: "metric" })).units).toBe("metric");
    expect((await call({ lat: 1, lng: 2, units: "imperial" })).units).toBe("imperial");
  });

  it("without units (older app builds) sends none, so the platform default applies", async () => {
    const input = await call({ lat: 1, lng: 2 });
    expect(input).toEqual({ locationId: "L1", lat: 1, lng: 2 });
  });
});
