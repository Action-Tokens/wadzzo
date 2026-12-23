import { ItemPrivacy } from "@wadzzo/db";

/**
 * Listings anyone may see. Drafts and not-for-sale items (a hunt's reward, docs/hunts) stay out of
 * the market, its search and its sitemap.
 */
export const VISIBLE_LISTINGS: ItemPrivacy[] = [
  ItemPrivacy.PUBLIC,
  ItemPrivacy.FOR_SALE,
  ItemPrivacy.PRIVATE,
  ItemPrivacy.TIER,
];
