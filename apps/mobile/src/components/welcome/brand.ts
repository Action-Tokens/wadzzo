/**
 * The platform's name and words, as in the web's `platformBranding`
 * (`packages/platform/src/branding/wadzzo.ts`). The mobile app installs on its
 * own (outside the pnpm workspace), so it can't import that package; keep
 * these in step with it.
 */
export const BRAND = {
  name: "Wadzzo",
  hashtag: "#Wadzzo",
  tagline: "Collect the real world",
  mark: require("../../../assets/brand/wadzzo-mark.png") as number,
} as const;

/** Legal pages linked from the onboarding's first screen. `/terms` is still to be published by the client. */
export const LEGAL = {
  terms: "https://web.wadzzo.com/terms",
  privacy: "https://web.wadzzo.com/privacy",
} as const;
