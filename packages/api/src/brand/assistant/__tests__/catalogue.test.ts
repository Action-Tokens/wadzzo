import { beforeAll, describe, expect, it, vi } from "vitest";

import { CATALOGUE, entry } from "../catalogue";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));

/** Every procedure of the brand app: path → "query" | "mutation". */
let procedures: Record<string, string> = {};

beforeAll(async () => {
  // Loading the whole router reads deployment settings; none is used here.
  vi.stubEnv("SKIP_ENV_VALIDATION", "1");
  // Settings some routers read when they load: test values, nothing is sent anywhere.
  vi.stubEnv("STORAGE_SECRET", process.env.MOTHER_SECRET ?? "");
  for (const k of [
    "PINATA_JWT",
    "SQUARE_ACCESS_TOKEN",
    "SQUARE_ENVIRONMENT",
    "NEXT_PUBLIC_HOME_DOMAIN",
  ])
    vi.stubEnv(k, "test");
  vi.stubEnv("NEXT_PUBLIC_URL", "http://localhost");
  const { appRouter } = await import("../../router");
  const defs = (
    appRouter as unknown as { _def: { procedures: Record<string, { _def: { type: string } }> } }
  )._def.procedures;
  procedures = Object.fromEntries(Object.entries(defs).map(([k, v]) => [k, v._def.type]));
}, 60_000);

describe("the functions the assistant may use", () => {
  it("are real portal functions of the right kind", () => {
    for (const e of CATALOGUE) {
      expect(procedures[e.id], e.id).toBe(e.kind === "read" ? "query" : "mutation");
    }
  });

  it("never include admin, sign-in, tokens, AI keys, the agent itself or wallet changes", () => {
    for (const e of CATALOGUE) {
      expect(e.id).not.toMatch(/^(admin|auth|mcpTokens|agent|pinAgent)\./);
      if (e.kind === "change")
        expect(e.id).not.toMatch(/^(aiSettings|wallet|walletBalance|fan\.trx|marketplace)\./);
    }
  });

  it("each have a unique id, a title and search words", () => {
    expect(new Set(CATALOGUE.map((e) => e.id)).size).toBe(CATALOGUE.length);
    for (const e of CATALOGUE) {
      expect(e.title.length, e.id).toBeGreaterThan(3);
      expect(e.words.length, e.id).toBeGreaterThan(0);
    }
  });

  it("can read something in every part of the portal", () => {
    for (const area of ["store", "posts", "events", "reports", "redeem", "ai", "map"] as const) {
      expect(
        CATALOGUE.some((e) => e.area === area && e.kind === "read"),
        area,
      ).toBe(true);
    }
  });

  it("are found by id", () => {
    expect(entry(CATALOGUE[0]!.id)).toBe(CATALOGUE[0]);
    expect(entry("admin.nothing")).toBeUndefined();
  });
});
