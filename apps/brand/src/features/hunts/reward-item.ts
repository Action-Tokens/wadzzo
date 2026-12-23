import type { MediaType } from "@wadzzo/db";

import type { RouterInputs } from "~/utils/api";

/**
 * The hunt's reward step (docs/superpowers/specs/2026-12-23-step-panels-design.md): no reward, an
 * item from the brand's store, or a new item uploaded right there.
 */
export type RewardChoice = "none" | "store" | "upload";

/**
 * A short code for a new reward item, made from its name: letters only, 4 to 12 of them (the
 * store's rule). A name too short gets REWARD after it; one with no letters is just REWARD.
 */
export function rewardItemCode(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z]/g, "");
  if (!letters) return "REWARD";
  return (letters.length < 4 ? letters + "REWARD" : letters).slice(0, 12);
}

/**
 * What the store's item create takes for a hunt reward: free, not for sale (only finishing the
 * hunt gives it), minted when claimed, and as many copies as fans who can claim it.
 */
export function rewardItemInput(
  item: { name: string; code: string; mediaType: MediaType; mediaUrl: string; thumbnail: string },
  limit: number,
): RouterInputs["fan"]["item"]["create"] {
  return {
    name: item.name.trim(),
    description: "",
    code: item.code.trim().toUpperCase(),
    mediaType: item.mediaType,
    mediaUrl: item.mediaUrl,
    thumbnail: item.thumbnail,
    price: 0,
    priceUSD: 0,
    limit,
    royaltyPercent: 0,
    mintNow: 0,
    access: "notForSale",
  };
}
