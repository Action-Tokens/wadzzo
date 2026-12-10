import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";

import { logGemini } from "./images";
import type { AiCall } from "./run";

/**
 * Answer a prompt with the web: OpenAI's web search tool, or Gemini's Google Search grounding.
 * Returns the answer text; logs its usage.
 */
export async function webSearchText(ai: AiCall, prompt: string): Promise<string> {
  const started = Date.now();
  if (ai.provider === "openai") {
    const res = await new OpenAI({ apiKey: ai.apiKey }).responses.create({
      model: ai.model,
      tools: [{ type: "web_search_preview" }],
      input: prompt,
    });
    const u = res.usage;
    await ai.log(
      {
        input: u?.input_tokens ?? 0,
        cachedInput: u?.input_tokens_details?.cached_tokens ?? 0,
        output: u?.output_tokens ?? 0,
        reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
      },
      { durationMs: Date.now() - started },
    );
    return res.output_text;
  }
  const res = await new GoogleGenAI({ apiKey: ai.apiKey }).models.generateContent({
    model: ai.model,
    contents: prompt,
    config: { tools: [{ googleSearch: {} }] },
  });
  await logGemini(ai, res.usageMetadata, started);
  return res.text ?? "";
}
