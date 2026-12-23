import type { AgentBlock } from "@wadzzo/agent-contract";
import type { AgentMessage } from "@wadzzo/api/brand/routers/agent";

export type WaitingQuestion = {
  message: AgentMessage;
  block: Extract<AgentBlock, { kind: "choices" | "pick_on_map" }>;
};

/**
 * The question the assistant is waiting on: an unanswered choices or tap-the-map card in the
 * newest answer, shown at the bottom of the panel in place of the typing box. Null when none.
 */
export function waitingQuestion(chat: {
  messages: AgentMessage[];
  working: boolean;
  pendingText: string | null;
}): WaitingQuestion | null {
  if (chat.working || chat.pendingText) return null;
  const last = chat.messages[chat.messages.length - 1];
  if (last?.role !== "assistant") return null;
  for (const block of last.blocks)
    if ((block.kind === "choices" || block.kind === "pick_on_map") && !block.answered)
      return { message: last, block };
  return null;
}
