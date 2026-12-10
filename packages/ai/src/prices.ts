/**
 * What a call costs, from its token counts.
 *
 * US dollars per 1M tokens, Standard tier. Checked on 2026-12-10 against
 * developers.openai.com/api/docs/pricing and aistudio.google.com/docs/pricing. Gemini's image
 * models had no confirmed token price then, so their calls log tokens with a cost of 0 until a
 * price is added. Override or add models without a deploy with AI_PRICES_JSON, e.g.
 * {"gemini-3.1-flash-image":{"input":0.5,"cachedInput":0.05,"output":30}}.
 */
export type Price = {
  input: number;
  cachedInput: number;
  output: number;
  /** Image input tokens, where they cost more than text (OpenAI image models). */
  imageInput?: number;
};

const DEFAULT_PRICES: Record<string, Price> = {
  "gpt-5.4-mini": { input: 0.75, cachedInput: 0.075, output: 4.5 },
  "gpt-4o-mini": { input: 0.15, cachedInput: 0.075, output: 0.6 },
  "gpt-4o": { input: 2.5, cachedInput: 1.25, output: 10 },
  "gpt-image-2": { input: 5, cachedInput: 1.25, output: 30, imageInput: 8 },
  "gemini-3.5-flash-lite": { input: 0.3, cachedInput: 0.03, output: 2.5 },
};

let cache: { raw: string | undefined; prices: Record<string, Price> } | null = null;

function prices(): Record<string, Price> {
  const raw = process.env.AI_PRICES_JSON;
  if (cache && cache.raw === raw) return cache.prices;
  let extra: Record<string, Price> = {};
  try {
    extra = raw ? (JSON.parse(raw) as Record<string, Price>) : {};
  } catch {
    console.error("[ai] AI_PRICES_JSON is not valid JSON; using the built-in prices");
  }
  const merged = { ...DEFAULT_PRICES, ...extra };
  cache = { raw, prices: merged };
  return merged;
}

export type AiTokens = {
  input?: number;
  /** Part of `input` that was read from the provider's cache. */
  cachedInput?: number;
  /** Part of `input` that was images (priced separately where the model does). */
  imageInput?: number;
  /** Includes reasoning/thinking tokens. */
  output?: number;
  /** Part of `output` spent thinking (shown, already priced as output). */
  reasoning?: number;
  images?: number;
};

/** Millionths of a dollar; 0 for a model with no price listed (its tokens are still logged). */
export function priceCall(model: string, t: AiTokens): number {
  const p = prices()[model];
  if (!p) return 0;
  const input = t.input ?? 0;
  const cached = Math.min(t.cachedInput ?? 0, input);
  const image = Math.min(t.imageInput ?? 0, input - cached);
  const text = input - cached - image;
  const usd =
    (text * p.input +
      image * (p.imageInput ?? p.input) +
      cached * p.cachedInput +
      (t.output ?? 0) * p.output) /
    1_000_000;
  return Math.round(usd * 1_000_000);
}

export const hasPrice = (model: string) => model in prices();
