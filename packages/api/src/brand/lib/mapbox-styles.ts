import { AppError, ErrorCodes } from "@wadzzo/errors";
import {
  cleanImportedStyle,
  localTemplateStyle,
  styleApiUrl,
  type MapTemplate,
  type StyleSpecification,
  type Theme,
} from "@wadzzo/map-style";

import { env } from "../../env";

/**
 * Template styles for new custom maps (docs/map-editor §6.3): fetched from the Mapbox Styles API
 * with the server token, cleaned (no inlined Standard, no account fields), and kept in memory for
 * an hour per server instance.
 */

const TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; style: Promise<StyleSpecification> }>();

async function fetchStyle(mapboxUrl: string): Promise<StyleSpecification> {
  const token = env.MAPBOX_TOKEN ?? env.NEXT_PUBLIC_MAPBOX_API;
  if (!token) throw new AppError(ErrorCodes.CONFIG_MISSING, { message: "MAPBOX_TOKEN is not set" });
  let res: Response;
  try {
    res = await fetch(styleApiUrl(mapboxUrl, token), { signal: AbortSignal.timeout(10_000) });
  } catch (cause) {
    throw new AppError(ErrorCodes.EXTERNAL_SERVICE_FAILED, {
      message: "Couldn't reach Mapbox to load the template. Try again.",
      cause,
    });
  }
  if (!res.ok)
    throw new AppError(ErrorCodes.EXTERNAL_SERVICE_FAILED, {
      message: `Mapbox didn't return the template (${res.status}). Try again.`,
    });
  return cleanImportedStyle((await res.json()) as StyleSpecification);
}

/** One style, from the cache when it's fresh. A failed fetch isn't cached. */
export function templateStyle(mapboxUrl: string): Promise<StyleSpecification> {
  const hit = cache.get(mapboxUrl);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.style;
  const style = fetchStyle(mapboxUrl);
  cache.set(mapboxUrl, { at: Date.now(), style });
  style.catch(() => cache.delete(mapboxUrl));
  return style;
}

/** Both themes of a template, as independent copies (safe to store and edit). */
export async function templateStyles(t: MapTemplate): Promise<Record<Theme, StyleSpecification>> {
  const ours = { light: localTemplateStyle(t, "light"), dark: localTemplateStyle(t, "dark") };
  if (ours.light && ours.dark) return { light: ours.light, dark: ours.dark };
  const [light, dark] = await Promise.all([
    templateStyle(t.styles.light),
    templateStyle(t.styles.dark),
  ]);
  return { light: structuredClone(light), dark: structuredClone(dark) };
}

/** For tests. */
export const clearTemplateCache = () => cache.clear();
