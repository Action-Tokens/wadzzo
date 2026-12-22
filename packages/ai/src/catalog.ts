/**
 * What can be chosen: providers, the three "slots" a brand picks a model for, the models
 * offered for each, and how usage is shown. Safe in the browser (no keys, no network).
 */

export const PROVIDERS = ["openai", "gemini"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_INFO: Record<
  Provider,
  { label: string; keyUrl: string; keyPlaceholder: string }
> = {
  openai: {
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "sk-…",
  },
  gemini: {
    label: "Google Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    keyPlaceholder: "AIza…",
  },
};

/**
 * A brand picks one provider and model per slot:
 * - text: writing, forms, hunts, tags, the map agent
 * - image: AI images and pin silhouettes
 * - map: the map editor's "Ask AI" (edits, plans and the look at the map)
 */
export const SLOTS = ["text", "image", "map"] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_INFO: Record<Slot, { label: string; hint: string }> = {
  text: { label: "Text", hint: "Writing, form filling, hunts, tags and the map agent" },
  image: { label: "Images", hint: "AI images and pin silhouettes" },
  map: { label: "Map editor", hint: "Ask AI in the map editor" },
};

/** Models offered for each slot, best default first. Brands may also pick any model their key lists. */
export const CURATED: Record<Provider, Record<Slot, readonly string[]>> = {
  openai: {
    text: ["gpt-5.4-mini", "gpt-4o-mini", "gpt-4o"],
    image: ["gpt-image-2"],
    map: ["gpt-5.4-mini"],
  },
  gemini: {
    text: ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"],
    image: ["gemini-3.1-flash-image", "gemini-3.1-flash-lite-image", "gemini-3-pro-image"],
    // The map editor's answer format is large and strict; Gemini is offered here only once
    // it passes a test against it (see docs/ai/README.md). Until then map edits use OpenAI.
    map: [],
  },
};

/** Whether a provider can serve a slot at all. */
export const providerServes = (provider: Provider, slot: Slot) =>
  CURATED[provider][slot].length > 0;

/**
 * Whether a model id from a provider's live model list fits a slot. The live list is long and
 * includes audio, embedding and video models; this keeps the ones that make sense.
 */
export function modelFitsSlot(provider: Provider, id: string, slot: Slot): boolean {
  if (slot === "map") return CURATED[provider].map.includes(id);
  const isImage =
    provider === "openai" ? /^(gpt-image|dall-e)/.test(id) : /image|nano-banana/.test(id);
  if (slot === "image") return isImage;
  if (isImage) return false;
  const skip =
    /(embed|tts|audio|realtime|transcribe|whisper|moderation|live|search|computer|robotics|deep-research|omni|genie|antigravity|decision|codex|instruct|babbage|davinci|sora|veo|lyria)/;
  if (skip.test(id)) return false;
  return provider === "openai" ? /^(gpt-|o\d)/.test(id) : id.startsWith("gemini-");
}

/** One credit is this many millionths of a US dollar (1 credit = $0.001). */
export const CREDIT_MICRO_USD = 1_000;
export const toCredits = (costMicroUsd: number) => costMicroUsd / CREDIT_MICRO_USD;

/** How an operation is named in the usage history. */
export const OPERATION_LABELS: Record<string, string> = {
  "ai.fill": "Fill a form",
  "ai.text": "Write a field",
  "ai.image": "AI image",
  "ai.enhance": "Enhance description",
  "hunt.assist": "Hunt assist",
  // older usage rows, from before hunts replaced trails
  "trail.assist": "Hunt assist",
  "silhouette.draw": "Pin silhouette",
  "silhouette.enhance": "Enhance silhouette",
  "tags.generate": "Suggest tags",
  "widget.describe": "Widget descriptions",
  "widget.chat": "Widget chat",
  "map.plan": "Map editor: plan",
  "map.edit": "Map editor: edit",
  "map.look": "Map editor: check",
  "agent.run": "Map agent",
  "agent.events": "Event finder",
};
export const operationLabel = (op: string) => OPERATION_LABELS[op] ?? op;

/** Where a call's key came from. */
export type KeySource = "brand" | "platform";

/** A brand key's state, as the settings screen shows it. */
export type KeyStatus = "ok" | "invalid" | "no_credits" | "error";
export const KEY_STATUS_LABEL: Record<KeyStatus, string> = {
  ok: "Working",
  invalid: "Invalid key",
  no_credits: "Out of credits",
  error: "Couldn't check",
};
