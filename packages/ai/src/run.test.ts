import { beforeEach, describe, expect, it, vi } from "vitest";

import { ErrorCodes, isAppError } from "@wadzzo/errors";

import type { StoredKey } from "./keys";

// Keys and free uses live in the database; here they're plain state.
const state = vi.hoisted(() => ({
  keys: [] as StoredKey[],
  freeLeft: 1,
  marked: [] as { provider: string; status: string }[],
  refunds: 0,
}));
vi.mock("./keys", async (orig) => ({
  ...(await orig<typeof import("./keys")>()),
  listKeys: vi.fn(async () => state.keys),
  listChoices: vi.fn(async () => []),
  readKey: vi.fn(async (_db: unknown, _owner: string, provider: string) => `${provider}-brand-key`),
  keyWorked: vi.fn(async () => undefined),
  markKey: vi.fn(async (_db: unknown, _owner: string, provider: string, status: string) => {
    state.marked.push({ provider, status });
  }),
}));
vi.mock("./quota", async (orig) => ({
  ...(await orig<typeof import("./quota")>()),
  reserveFreeUse: vi.fn(async () => {
    if (state.freeLeft <= 0) return false;
    state.freeLeft--;
    return true;
  }),
  refundFreeUse: vi.fn(async () => {
    state.refunds++;
    state.freeLeft++;
  }),
}));
vi.mock("./usage", async (orig) => ({
  ...(await orig<typeof import("./usage")>()),
  recordAiUsage: vi.fn(async () => undefined),
}));

const { runAi } = await import("./run");

const db = {} as never;
const brand = { userId: "BRAND", isAdmin: false, slot: "text" as const, operation: "ai.text" };
const key = (provider: "openai" | "gemini", status: StoredKey["status"] = "ok"): StoredKey =>
  ({ provider, last4: "abcd", status, checkedAt: new Date() }) as StoredKey;

beforeEach(() => {
  process.env.OPENAI_API_KEY = "platform-openai";
  state.keys = [];
  state.freeLeft = 1;
  state.marked = [];
  state.refunds = 0;
});

describe("which key an AI call uses", () => {
  it("uses the brand's own key first, without touching the free uses", async () => {
    state.keys = [key("gemini")];
    const used = await runAi(db, brand, async (ai) => `${ai.source}:${ai.apiKey}`);
    expect(used).toBe("brand:gemini-brand-key");
    expect(state.freeLeft).toBe(1);
  });

  it("uses a free use on the platform's key when the brand has no key", async () => {
    const used = await runAi(db, brand, async (ai) => `${ai.source}:${ai.apiKey}`);
    expect(used).toBe("platform:platform-openai");
    expect(state.freeLeft).toBe(0);
  });

  it("moves to a free use when the brand's key is out of credits, and marks the key", async () => {
    state.keys = [key("openai")];
    const used = await runAi(db, brand, async (ai) => {
      if (ai.source === "brand")
        throw Object.assign(new Error("You exceeded your current quota"), { status: 429 });
      return ai.source;
    });
    expect(used).toBe("platform");
    expect(state.marked).toEqual([{ provider: "openai", status: "no_credits" }]);
  });

  it("says where to add a key once the free uses are gone", async () => {
    state.freeLeft = 0;
    const err = await runAi(db, brand, async () => "never").catch((e: unknown) => e);
    expect(isAppError(err) && err.code).toBe(ErrorCodes.AI_LIMIT_REACHED);
    expect((err as Error).message).toContain("AI & credits page");
  });

  it("gives the free use back when the call fails", async () => {
    await expect(
      runAi(db, brand, async () => {
        throw new Error("model timed out");
      }),
    ).rejects.toThrow();
    expect(state.refunds).toBe(1);
    expect(state.freeLeft).toBe(1);
  });

  it("doesn't fall back for errors that aren't about the key", async () => {
    state.keys = [key("openai")];
    const work = vi.fn(async () => {
      throw new Error("model timed out");
    });
    await expect(runAi(db, brand, work)).rejects.toThrow();
    expect(work).toHaveBeenCalledTimes(1);
    expect(state.freeLeft).toBe(1);
  });

  it("skips a key that failed recently", async () => {
    state.keys = [key("openai", "invalid")];
    const used = await runAi(db, brand, async (ai) => ai.source);
    expect(used).toBe("platform");
  });

  it("admins use the platform's key with no limit", async () => {
    state.freeLeft = 0;
    const used = await runAi(db, { ...brand, isAdmin: true }, async (ai) => ai.source);
    expect(used).toBe("platform");
  });
});
