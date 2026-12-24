import { describe, expect, it } from "vitest";

import type { AgentMessage } from "@wadzzo/api/brand/routers/agent";

import { canRegenerate } from "./answer-controls";

const msg = (id: string, role: "user" | "assistant") =>
  ({
    id,
    role,
    text: "t",
    blocks: [],
    steps: [],
    createdAt: new Date(),
  }) as unknown as AgentMessage;
const chat = (messages: AgentMessage[], more: object = {}) => ({
  messages,
  working: false,
  pendingText: null,
  actions: {},
  confirming: undefined,
  ...more,
});

describe("which answer can be asked again (Regenerate)", () => {
  const messages = [
    msg("u1", "user"),
    msg("a1", "assistant"),
    msg("u2", "user"),
    msg("a2", "assistant"),
  ];

  it("only the newest answer can be regenerated", () => {
    expect(canRegenerate(chat(messages), "a2")).toBe(true);
    expect(canRegenerate(chat(messages), "a1")).toBe(false);
  });

  it("not while an answer is running or being sent", () => {
    expect(canRegenerate(chat(messages, { working: true }), "a2")).toBe(false);
    expect(canRegenerate(chat(messages, { pendingText: "hi" }), "a2")).toBe(false);
  });

  it("not when the newest message is the brand's", () => {
    expect(canRegenerate(chat([...messages, msg("u3", "user")]), "a2")).toBe(false);
  });

  it("not when its change was confirmed, or is being confirmed", () => {
    const withChange = [
      msg("u1", "user"),
      {
        ...msg("a1", "assistant"),
        blocks: [{ kind: "proposal", id: "p", actionId: "x", summary: "s", action: {} }],
      } as unknown as AgentMessage,
    ];
    expect(canRegenerate(chat(withChange), "a1")).toBe(true);
    expect(
      canRegenerate(chat(withChange, { actions: { x: { status: "done", result: null } } }), "a1"),
    ).toBe(false);
    expect(canRegenerate(chat(withChange, { confirming: "x" }), "a1")).toBe(false);
    expect(
      canRegenerate(
        chat(withChange, { actions: { x: { status: "cancelled", result: null } } }),
        "a1",
      ),
    ).toBe(true);
  });
});
