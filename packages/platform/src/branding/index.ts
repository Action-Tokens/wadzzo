import { clintonCountyBranding } from "./clintoncounty";
import type { PlatformBranding } from "./types";
import { wadzzoBranding } from "./wadzzo";

export type { PlatformBranding } from "./types";

const BRANDINGS: Readonly<Record<string, PlatformBranding>> = {
  [wadzzoBranding.slug]: wadzzoBranding,
  [clintonCountyBranding.slug]: clintonCountyBranding,
};

/** The branding of `slug`; unknown slugs fall back to Wadzzo's. */
export const getPlatformBranding = (slug: string): PlatformBranding =>
  BRANDINGS[slug] ?? wadzzoBranding;

const configuredSlug =
  process.env.NEXT_PUBLIC_PLATFORM_SLUG ?? process.env.PLATFORM_SLUG ?? "wadzzo";

if (!(configuredSlug in BRANDINGS)) {
  console.warn(
    `[platform] No branding for "${configuredSlug}", so this deployment shows Wadzzo's. ` +
      `Add packages/platform/src/branding/${configuredSlug}.ts and register it in branding/index.ts.`,
  );
}

/**
 * The branding of this deployment. `NEXT_PUBLIC_PLATFORM_SLUG` is set from
 * `PLATFORM_SLUG` by each app's next.config.js so browser bundles know it too.
 */
export const platformBranding: PlatformBranding = getPlatformBranding(configuredSlug);

const present = (s: string | null | undefined): s is string => Boolean(s?.trim());

/**
 * The first usable image of `candidates` (missing and empty ones are skipped),
 * else this platform's own mark. Use it wherever a pin's picture is shown:
 * the pin's own image, then its brand's image, then the platform's.
 */
export const imageOrPlatform = (
  ...candidates: readonly (string | null | undefined)[]
): string => candidates.find(present) ?? platformBranding.assets.mark;

/** Same chain, but with the platform mark as an absolute URL, for API responses read by other origins. */
export const imageOrPlatformUrl = (
  ...candidates: readonly (string | null | undefined)[]
): string =>
  candidates.find(present) ?? `${platformBranding.urls.fanApp}${platformBranding.assets.mark}`;
