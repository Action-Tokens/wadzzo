import { describe, expect, it } from "vitest";

import type { CardField } from "@wadzzo/agent-contract";

import {
  answerText,
  cardValues,
  guidedQuestions,
  hintText,
  questionText,
  readAnswer,
  sendable,
  walletInput,
} from "./guided";

const name: CardField = { key: "name", label: "Name", kind: "text", required: true, maxLength: 5 };
const description: CardField = {
  key: "description",
  label: "Description",
  kind: "textarea",
  required: false,
  maxLength: 500,
};
const price: CardField = { key: "price", label: "Price", kind: "number", required: true, min: 0 };
const spots: CardField = { key: "spots", label: "Spots", kind: "summary", required: true };
const keys = (fields: CardField[]) => fields.map((f) => f.key);

describe("which questions the chat asks", () => {
  it("asks only what isn't filled", () => {
    expect(keys(guidedQuestions([name, description, price], { name: "Cap", price: 5 }))).toEqual([
      "description",
    ]);
  });

  it("asks again a value that breaks the rules", () => {
    expect(keys(guidedQuestions([name, price], { name: "Too long name", price: 5 }))).toEqual([
      "name",
    ]);
    expect(keys(guidedQuestions([name, price], { name: "Cap", price: -1 }))).toEqual(["price"]);
  });

  it("asks again a number or yes/no the AI wrote as text", () => {
    const on: CardField = { key: "on", label: "On", kind: "switch", required: true };
    expect(keys(guidedQuestions([price, on], { price: "5", on: "yes" }))).toEqual(["price", "on"]);
    expect(keys(guidedQuestions([price, on], { price: 5, on: false }))).toEqual([]);
  });

  it("never asks a summary box", () => {
    expect(keys(guidedQuestions([spots, name], {}))).toEqual(["name"]);
  });
});

describe("the help line under a question", () => {
  it("says what is allowed", () => {
    expect(
      hintText({
        key: "code",
        label: "Code",
        kind: "text",
        required: true,
        minLength: 1,
        maxLength: 12,
      }),
    ).toBe("Required · 1–12 characters");
    expect(hintText(description)).toBe("Optional · up to 500 characters");
    expect(
      hintText({
        key: "royalty",
        label: "Royalty",
        kind: "number",
        required: true,
        min: 0,
        max: 100,
      }),
    ).toBe("Required · a number from 0 to 100");
  });
});

describe("checking an answer", () => {
  it("says what's wrong in plain words", () => {
    expect(readAnswer({ ...name, maxLength: 3 }, "Hello")).toEqual({
      problem: "That's 5 characters: up to 3, please.",
    });
    expect(readAnswer(name, "  ")).toEqual({ problem: "Name is needed." });
    expect(readAnswer(price, "abc")).toEqual({ problem: "Please type a number." });
    expect(readAnswer(price, "-2")).toEqual({ problem: "That's less than 0." });
  });

  it("gives the value to save", () => {
    expect(readAnswer(description, "")).toEqual({ value: undefined });
    expect(readAnswer(price, "7")).toEqual({ value: 7 });
    expect(readAnswer(name, " Cap ")).toEqual({ value: "Cap" });
  });
});

describe("the question itself", () => {
  it("reads like a person asking", () => {
    expect(questionText({ key: "code", label: "Code", kind: "text", required: true })).toBe(
      "What's the code?",
    );
    expect(questionText(description)).toBe("Any description?");
    expect(
      questionText({ key: "thumbnail", label: "Thumbnail", kind: "picture", required: true }),
    ).toBe("Upload the thumbnail");
  });

  it("shows an answer back in words", () => {
    expect(answerText(description, undefined)).toBe("—");
    expect(answerText({ key: "on", label: "On", kind: "switch", required: false }, true)).toBe(
      "Yes",
    );
    expect(
      answerText({ key: "t", label: "T", kind: "picture", required: true }, "https://b/x.png"),
    ).toBe("Uploaded");
    expect(answerText(price, 7)).toBe("7");
  });
});

describe("a change's starting values", () => {
  it("are its named values, or its one value as `value`", () => {
    expect(cardValues({ name: "Cap" })).toEqual({ name: "Cap" });
    expect(cardValues("https://b/x.png")).toEqual({ value: "https://b/x.png" });
    expect(cardValues(null)).toEqual({ value: null });
  });
});

describe("what is sent", () => {
  it("an empty box that must be sent goes as null; other empty ones are left out", () => {
    const limit: CardField = {
      key: "limit",
      label: "Limit",
      kind: "number",
      required: false,
      nullable: true,
    };
    expect(
      sendable([limit, description], { limit: undefined, description: undefined, name: "Cap" }),
    ).toEqual({
      limit: null,
      name: "Cap",
    });
  });
});

describe("whole numbers and numbers above a value", () => {
  const limit: CardField = {
    key: "limit",
    label: "Limit",
    kind: "number",
    required: false,
    integer: true,
    min: 1,
  };
  const rate: CardField = {
    key: "rate",
    label: "Rate",
    kind: "number",
    required: true,
    min: 0,
    minExclusive: true,
  };

  it("say so in the help line", () => {
    expect(hintText(limit)).toBe("Optional · a whole number, 1 or more");
    expect(hintText(rate)).toBe("Required · a number above 0");
  });

  it("refuse what the portal would refuse", () => {
    expect(readAnswer(limit, "2.5")).toEqual({ problem: "Please type a whole number." });
    expect(readAnswer(rate, "0")).toEqual({ problem: "It has to be more than 0." });
    expect(readAnswer(rate, "0.5")).toEqual({ value: 0.5 });
  });
});

describe("clearing what the AI wrote", () => {
  it("sends a box the brand emptied as null, so the AI's value isn't used", () => {
    expect(sendable([description], { description: undefined }, { description: "AI text" })).toEqual(
      { description: null },
    );
  });

  it("leaves an emptied box out of what the wallet signs", () => {
    const limit: CardField = {
      key: "limit",
      label: "Limit",
      kind: "number",
      required: false,
      nullable: true,
    };
    expect(
      walletInput(
        [description, limit, name],
        { name: "Cap", description: "AI text", limit: 5, code: "CAP" },
        { name: "Hat", description: null, limit: null },
      ),
    ).toEqual({ name: "Hat", limit: null, code: "CAP" });
  });

  it("uses the card's answer for a change with one bare value", () => {
    const pic: CardField = { key: "value", label: "Picture", kind: "picture", required: true };
    expect(walletInput([pic], "https://old", { value: "https://new" })).toBe("https://new");
  });
});
