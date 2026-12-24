import { describe, expect, it } from "vitest";

import { afterSigning, itemReport, walletFor, walletStepLabel, walletTitle } from "./wallet-report";

describe("a store item made from the chat", () => {
  it("says it's in the store, with its id for the card's link", () => {
    expect(itemReport({ name: " Test cap " }, 42)).toEqual({
      ok: true,
      message: "“Test cap” is in your store.",
      id: "42",
    });
  });

  it("keeps the card open when the wallet didn't sign", () => {
    expect(itemReport({ name: "Test cap" }, null)).toEqual({
      ok: false,
      message: "“Test cap” wasn't created. You can try again.",
    });
  });
});

describe("the card's button while the wallet works", () => {
  it("names each step in plain words", () => {
    expect(walletStepLabel("creating")).toBe("Creating…");
    expect(walletStepLabel("signing")).toBe("Sign in your wallet…");
    expect(walletStepLabel("confirming")).toBe("Confirming…");
    expect(walletStepLabel("idle")).toBeNull();
  });
});

describe("after the wallet has signed", () => {
  const made = { ok: true, message: "“Cap” is in your store.", id: "7" };

  it("only saves the result again, never makes the item twice", () => {
    expect(afterSigning(made)).toEqual({ step: "save", label: "Save to the chat" });
  });

  it("signs again when nothing was made", () => {
    expect(afterSigning(null)).toEqual({ step: "sign", label: null });
    expect(afterSigning({ ok: false, message: "not signed" })).toEqual({
      step: "sign",
      label: null,
    });
  });
});

describe("who pays for a wallet change from the chat", () => {
  it("is the brand's own wallet when the brand chats", () => {
    expect(walletFor(true, undefined)).toEqual({ signs: true, label: "Create and sign" });
  });

  it("is the platform when an admin acts for a brand: confirmed like any other card", () => {
    expect(walletFor(true, "brandId")).toEqual({
      signs: false,
      label: "Create (the platform pays)",
    });
  });

  it("is nobody's for a change without a wallet", () => {
    expect(walletFor(false, "brandId")).toEqual({ signs: false, label: null });
  });
});

describe("a wallet card's title for an admin acting for a brand", () => {
  it("says the platform pays, never the admin's wallet", () => {
    expect(walletTitle("Make a new store item (your wallet signs it)", "brandId")).toBe(
      "Make a new store item (the platform pays)",
    );
  });

  it("is unchanged for the brand itself", () => {
    const t = "Make a new store item (your wallet signs it)";
    expect(walletTitle(t, undefined)).toBe(t);
  });
});
