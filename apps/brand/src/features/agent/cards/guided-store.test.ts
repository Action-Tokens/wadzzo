import { describe, expect, it } from "vitest";

import type { CardField } from "@wadzzo/agent-contract";

import { canSkipRest, guidedStep, startGuided } from "./guided-store";

const field = (key: string, required: boolean): CardField => ({
  key,
  label: key,
  kind: "text",
  required,
});

describe("going through the questions", () => {
  it("an answer moves on, and the last one finishes", () => {
    let s = startGuided(["code", "description"]);
    s = guidedStep(s, { type: "answer", value: "CAP" });
    expect(s).toMatchObject({ at: 1, answers: { code: "CAP" }, done: false });
    s = guidedStep(s, { type: "answer", value: "Warm" });
    expect(s.done).toBe(true);
  });

  it("nothing to ask: done at once", () => {
    expect(startGuided([]).done).toBe(true);
  });

  it("skip notes it and moves on", () => {
    const s = guidedStep(startGuided(["description", "limit"]), { type: "skip" });
    expect(s).toMatchObject({ at: 1, skipped: ["description"] });
  });

  it("back goes one up, never below the first", () => {
    let s = guidedStep(startGuided(["a", "b"]), { type: "answer", value: "x" });
    s = guidedStep(s, { type: "back" });
    expect(s.at).toBe(0);
    expect(guidedStep(s, { type: "back" }).at).toBe(0);
  });

  it("skip the rest skips every question left and finishes", () => {
    const s = guidedStep(startGuided(["a", "b", "c"]), { type: "skipRest" });
    expect(s).toMatchObject({ done: true, skipped: ["a", "b", "c"] });
  });

  it("change something asks that one again, then back to the summary", () => {
    let s = guidedStep(startGuided(["a"]), { type: "answer", value: "x" });
    s = guidedStep(s, { type: "edit", key: "a" });
    expect(s).toMatchObject({ at: 0, done: false, editing: true });
    s = guidedStep(s, { type: "answer", value: "y" });
    expect(s).toMatchObject({ done: true, editing: false, answers: { a: "y" } });
  });

  it("change something the AI filled adds that question", () => {
    let s = guidedStep(startGuided(["a"]), { type: "answer", value: "x" });
    s = guidedStep(s, { type: "edit", key: "name" });
    expect(s).toMatchObject({ keys: ["a", "name"], at: 1, done: false });
  });

  it("an answer takes a question off the skipped list", () => {
    let s = guidedStep(startGuided(["a", "b"]), { type: "skip" });
    s = guidedStep(s, { type: "back" });
    s = guidedStep(s, { type: "answer", value: "x" });
    expect(s.skipped).toEqual([]);
  });
});

describe("skip the rest", () => {
  const fields = [field("code", true), field("description", false), field("limit", false)];

  it("only when every question left is optional, and more than one", () => {
    const s = startGuided(["code", "description", "limit"]);
    expect(canSkipRest(s, fields)).toBe(false);
    const after = guidedStep(s, { type: "answer", value: "CAP" });
    expect(canSkipRest(after, fields)).toBe(true);
    expect(canSkipRest(guidedStep(after, { type: "skip" }), fields)).toBe(false);
  });
});
