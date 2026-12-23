import { describe, expect, it } from "vitest";

import { waitingQuestion } from "./waiting-question";

const ask = {
  kind: "choices",
  id: "c",
  question: "q",
  options: [],
  multiple: false,
  allowOther: true,
};
const msg = (role: "user" | "assistant", blocks: unknown[] = []) =>
  ({ id: role + blocks.length, role, text: "", blocks, steps: [] }) as never;

describe("the question shown in place of the typing box", () => {
  it("is the newest answer's unanswered question", () => {
    expect(
      waitingQuestion({ messages: [msg("assistant", [ask])], working: false, pendingText: null })
        ?.block.id,
    ).toBe("c");
  });

  it("is none once answered, while working, or after the person wrote", () => {
    expect(
      waitingQuestion({
        messages: [msg("assistant", [{ ...ask, answered: ["x"] }])],
        working: false,
        pendingText: null,
      }),
    ).toBeNull();
    expect(
      waitingQuestion({ messages: [msg("assistant", [ask])], working: true, pendingText: null }),
    ).toBeNull();
    expect(
      waitingQuestion({
        messages: [msg("assistant", [ask]), msg("user")],
        working: false,
        pendingText: null,
      }),
    ).toBeNull();
  });
});
