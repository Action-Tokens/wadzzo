import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { modelFitsSlot, toCredits } from "./catalog";
import { decryptSecret, encryptSecret } from "./crypto";
import { classifyKeyError } from "./keys";
import { priceCall } from "./prices";

describe("stored keys", () => {
  it("encrypts and decrypts a key, never keeping it in plain text", () => {
    process.env.AI_KEYS_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    const sealed = encryptSecret("sk-test-1234");
    expect(sealed).not.toContain("sk-test");
    expect(decryptSecret(sealed)).toBe("sk-test-1234");
  });
});

describe("provider errors", () => {
  it("tells an empty balance from a bad key from anything else", () => {
    expect(classifyKeyError({ status: 429, message: "insufficient_quota" })?.status).toBe(
      "no_credits",
    );
    expect(classifyKeyError({ status: 401, message: "Incorrect API key provided" })?.status).toBe(
      "invalid",
    );
    expect(
      classifyKeyError({ message: "API key not valid. Please pass a valid API key." })?.status,
    ).toBe("invalid");
    expect(classifyKeyError(new Error("socket hang up"))).toBeNull();
  });
});

describe("cost", () => {
  it("prices input, cached input and output tokens (micro-USD)", () => {
    // gpt-5.4-mini: $0.75 in, $0.075 cached, $4.50 out per 1M tokens.
    expect(priceCall("gpt-5.4-mini", { input: 1_000_000, output: 0 })).toBe(750_000);
    expect(priceCall("gpt-5.4-mini", { input: 1000, cachedInput: 1000, output: 1000 })).toBe(
      75 + 4500,
    );
    expect(priceCall("some-unknown-model", { input: 1000 })).toBe(0);
    expect(toCredits(750_000)).toBe(750);
  });

  it("only offers models that fit the kind of work", () => {
    expect(modelFitsSlot("openai", "gpt-image-2", "image")).toBe(true);
    expect(modelFitsSlot("openai", "gpt-image-2", "text")).toBe(false);
  });
});
