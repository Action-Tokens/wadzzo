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

type ProposalBlock = Extract<AgentBlock, { kind: "proposal" }>;
export type GuidedProposal = { message: AgentMessage; block: ProposalBlock };

/**
 * The portal change the chat is asking questions about (docs/assistant, "Guided questions"):
 * the first waiting `run_action` with boxes whose questions aren't done (`finished`, from the
 * browser's progress), in the newest answer that has one, so a change stays reachable after the
 * brand asked something else. Its question shows in place of the typing box; a question card in
 * the newest answer comes first.
 */
export function guidedProposal(
  chat: {
    messages: AgentMessage[];
    working: boolean;
    pendingText: string | null;
    actions: Record<string, { status: string } | undefined>;
  },
  finished: (actionId: string) => boolean = () => false,
): GuidedProposal | null {
  if (chat.working || chat.pendingText) return null;
  const last = chat.messages[chat.messages.length - 1];
  if (last?.role !== "assistant") return null;
  const asking = waitingQuestion(chat);
  for (const message of [...chat.messages].reverse()) {
    if (message.role !== "assistant") continue;
    for (const block of message.blocks) {
      if (block.kind !== "proposal" || block.action.type !== "run_action") continue;
      if (!block.action.fields?.length) continue;
      if ((chat.actions[block.actionId]?.status ?? "pending") !== "pending") continue;
      if (finished(block.actionId)) continue;
      return asking && message !== last ? null : { message, block };
    }
  }
  return null;
}
