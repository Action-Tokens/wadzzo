import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";

import type { AiConfig } from "./run";

export type ChatOptions = {
  /** The output limit (on OpenAI reasoning models it covers the thinking too). */
  maxTokens?: number;
  /** Only set it for models that take it (OpenAI's reasoning models ignore it). */
  temperature?: number;
  /** OpenAI reasoning effort; Gemini uses its own default thinking. */
  reasoning?: "low" | "medium" | "high";
};

/**
 * The chat model for a resolved config: OpenAI or Gemini, with usage logging attached when the
 * config came from runAi / jobAi. Use it like any LangChain chat model: invoke, stream,
 * withStructuredOutput, bindTools.
 */
export function chatModel(
  ai: AiConfig & { callbacks?: BaseCallbackHandler[] },
  opts: ChatOptions = {},
): BaseChatModel {
  if (ai.provider === "openai")
    return new ChatOpenAI({
      model: ai.model,
      apiKey: ai.apiKey,
      maxTokens: opts.maxTokens,
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
      ...(opts.reasoning ? { reasoning: { effort: opts.reasoning } } : {}),
      callbacks: ai.callbacks,
    });
  return new ChatGoogleGenerativeAI({
    model: ai.model,
    apiKey: ai.apiKey,
    maxOutputTokens: opts.maxTokens,
    ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    callbacks: ai.callbacks,
  });
}

/** Text from a message's content (a string, or a list of parts). */
export function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((p) => (typeof p === "string" ? p : ((p as { text?: string }).text ?? "")))
      .join("");
  return "";
}

/** One system + user message in, plain text out. */
export async function completeText(
  ai: AiConfig & { callbacks?: BaseCallbackHandler[] },
  system: string,
  user: string,
  opts: ChatOptions = {},
): Promise<string> {
  const res = await chatModel(ai, opts).invoke([new SystemMessage(system), new HumanMessage(user)]);
  return contentText(res.content).trim();
}
