import { describe, expect, it } from "vitest";

import { fieldState } from "./field-state";

describe("how a form box looks", () => {
  it("marks a required box", () => {
    expect(fieldState({ required: true })).toEqual({ tag: "Required", tone: "required" });
  });

  it("marks an optional box", () => {
    expect(fieldState({})).toEqual({ tag: "(optional)", tone: "optional" });
  });

  it("leaves the tag off a control that always has a value", () => {
    expect(fieldState({ optional: false })).toEqual({ tag: null, tone: "optional" });
  });

  it("turns a box with a problem red, still saying it is required", () => {
    expect(fieldState({ required: true, error: "Add a title" })).toEqual({
      tag: "Required",
      tone: "invalid",
    });
  });
});
