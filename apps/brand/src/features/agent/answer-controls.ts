import type { AgentMessage } from "@wadzzo/api/brand/routers/agent";

/**
 * Regenerate (docs/assistant, "Stop, Regenerate, Copy"): only the newest answer, and only when
 * nothing is running or being sent.
 */
export function canRegenerate(
  chat: {
    messages: AgentMessage[];
    working: boolean;
    pendingText: string | null;
    actions: Record<string, { status: string } | undefined>;
    confirming?: string;
  },
  messageId: string,
): boolean {
  if (chat.working || chat.pendingText) return false;
  const last = chat.messages[chat.messages.length - 1];
  if (last?.id !== messageId || last.role !== "assistant") return false;
  // A change already confirmed (or being confirmed) would be lost and made again.
  return last.blocks.every(
    (b) =>
      b.kind !== "proposal" ||
      (chat.confirming !== b.actionId &&
        ["pending", "cancelled"].includes(chat.actions[b.actionId]?.status ?? "pending")),
  );
}
