import { describe, expect, it } from "vitest";

import { guidedProposal, waitingQuestion } from "./waiting-question";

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

describe("the change the chat is asking questions about", () => {
  const field = { key: "code", label: "Code", kind: "text", required: true };
  const change = (actionId: string, fields: unknown[] = [field]) => ({
    kind: "proposal",
    id: `p-${actionId}`,
    actionId,
    summary: "s",
    action: {
      type: "run_action",
      action: { id: "fan.item.create", title: "t", danger: false },
      input: {},
      fields,
    },
  });
  const chat = (blocks: unknown[], more: object = {}) => ({
    messages: [msg("assistant", blocks)],
    working: false,
    pendingText: null,
    actions: {},
    ...more,
  });

  it("is the newest answer's waiting portal change with boxes", () => {
    expect(guidedProposal(chat([change("a1")]))?.block.actionId).toBe("a1");
  });

  it("is a change in an older answer still waiting, once the brand asked something else", () => {
    const later = { ...chat([change("a1")]) };
    later.messages = [...later.messages, msg("user"), msg("assistant", [])];
    expect(guidedProposal(later)?.block.actionId).toBe("a1");
  });

  it("waits while the newest answer has its own question card", () => {
    const later = { ...chat([change("a1")]) };
    later.messages = [...later.messages, msg("user"), msg("assistant", [ask])];
    expect(guidedProposal(later)).toBeNull();
  });

  it("is none while working, or for a change with no boxes", () => {
    expect(guidedProposal(chat([change("a1")], { working: true }))).toBeNull();
    expect(guidedProposal(chat([change("a1", [])]))).toBeNull();
  });

  it("moves to the next change once one is confirmed or its questions are done", () => {
    const two = [change("a1"), change("a2")];
    expect(
      guidedProposal(chat(two, { actions: { a1: { status: "done", result: null } } }))?.block
        .actionId,
    ).toBe("a2");
    expect(guidedProposal(chat(two), (id) => id === "a1")?.block.actionId).toBe("a2");
  });

  it("is none for a hunt card (it keeps its own card)", () => {
    expect(
      guidedProposal(
        chat([
          {
            kind: "proposal",
            id: "h",
            actionId: "h1",
            summary: "s",
            action: { type: "update_hunt" },
          },
        ]),
      ),
    ).toBeNull();
  });
});
