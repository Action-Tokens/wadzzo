// Server-only: keys, provider calls and the usage log. Browser code imports "@wadzzo/ai/catalog".
export * from "./catalog";
export { chatModel, completeText, contentText, type ChatOptions } from "./chat";
export { canStoreKeys, decryptSecret, encryptSecret } from "./crypto";
export type { SqlDb } from "./db";
export { generateImage, type ImageAspect, type ImageRequest, type ImageResult } from "./images";
export {
  classifyKeyError,
  clearChoice,
  keyUsable,
  listChoices,
  listKeys,
  liveModels,
  markKey,
  readKey,
  removeKey,
  saveKey,
  setChoice,
  type ModelChoice,
  type StoredKey,
} from "./keys";
export { hasPrice, priceCall, type AiTokens } from "./prices";
export { freeDailyLimit, freeUsesLeft, quotaKindOf, type QuotaKind } from "./quota";
export {
  defaultModel,
  friendlyAiError,
  jobAi,
  platformKey,
  platformProviders,
  refundJobRoute,
  routeForJob,
  runAi,
  type AiCall,
  type AiConfig,
  type AiRequest,
  type JobAi,
  type JobAiRoute,
} from "./run";
export { webSearchText } from "./search";
export { recordAiUsage, UsageCallback, type UsageRow, type UsageScope } from "./usage";
// Message types for chatModel, so callers don't depend on LangChain directly.
export { AIMessage, HumanMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
