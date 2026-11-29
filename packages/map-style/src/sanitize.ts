import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import type { MapDoc, Theme } from "./doc";
import { isReservedId, THEMES } from "./doc";
import { jsonBytes, MAP_LIMITS } from "./limits";

/**
 * Server-side safety pass, run on every save and publish (docs/map-editor §5.4):
 * - every URL in a style must point at Mapbox or one of our own hosts (stops embeds loading
 *   tracking URLs);
 * - oversized `metadata` is dropped;
 * - reserved ids (`wz-draw-`, `wz-pin`) are only allowed for drawn content;
 * - size and feature-count limits.
 */

export type SanitizeProblem = { theme?: Theme; path: string; message: string };

export type SanitizeOptions = {
  /** Extra hosts allowed in URLs, e.g. our S3 bucket (`bucket.s3.amazonaws.com`). */
  extraHosts?: readonly string[];
};

const MAPBOX_HOST = /^(api\.mapbox\.com|([a-z0-9-]+\.)*tiles\.mapbox\.com)$/i;
/**
 * What counts as a URL to check: "scheme://…", "//host…", or a scheme that loads something by
 * itself. Plain values such as a filter's "building:part" aren't URLs.
 */
const LOOKS_LIKE_URL = /^([a-z][a-z0-9+.-]*:\/\/|\/\/|(data|blob|javascript|file|ftp):)/i;
/** Inline images (Standard's colour-theme LUT) load nothing from the network. */
const INLINE_IMAGE = /^data:image\/(png|jpeg|webp);base64,/i;

/** Whether a URL found in a style may be loaded by viewers. */
export function isAllowedStyleUrl(value: string, extraHosts: readonly string[] = []): boolean {
  if (value.startsWith("mapbox://") || INLINE_IMAGE.test(value)) return true;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return MAPBOX_HOST.test(host) || extraHosts.some((h) => h.toLowerCase() === host);
}

function checkUrls(
  value: unknown,
  path: string,
  extraHosts: readonly string[],
  out: string[],
): void {
  if (typeof value === "string") {
    if (LOOKS_LIKE_URL.test(value) && !isAllowedStyleUrl(value, extraHosts)) out.push(path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkUrls(v, `${path}[${i}]`, extraHosts, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "metadata") continue;
      checkUrls(v, path ? `${path}.${k}` : k, extraHosts, out);
    }
  }
}

function dropBigMetadata(target: { metadata?: unknown }) {
  if (target.metadata !== undefined && jsonBytes(target.metadata) > MAP_LIMITS.metadataBytes)
    delete target.metadata;
}

function sanitizeStyle(
  style: StyleSpecification,
  theme: Theme,
  opts: SanitizeOptions,
  problems: SanitizeProblem[],
) {
  dropBigMetadata(style);
  for (const layer of style.layers) dropBigMetadata(layer);

  const badUrls: string[] = [];
  checkUrls(style, "", opts.extraHosts ?? [], badUrls);
  for (const path of badUrls)
    problems.push({ theme, path, message: "Only Mapbox and Wadzzo URLs are allowed in a map" });

  for (const id of Object.keys(style.sources ?? {}))
    if (isReservedId(id))
      problems.push({ theme, path: `sources.${id}`, message: `"${id}" is a reserved source id` });
  style.layers.forEach((layer, i) => {
    if (isReservedId(layer.id))
      problems.push({
        theme,
        path: `layers[${i}]`,
        message: `"${layer.id}" is a reserved layer id`,
      });
  });
}

/**
 * Returns a cleaned copy of the doc and the problems that block saving it. The doc is expected to
 * have passed `mapDocSchema` already.
 */
export function sanitizeDoc(
  doc: MapDoc,
  opts: SanitizeOptions = {},
): { doc: MapDoc; problems: SanitizeProblem[] } {
  const clean = structuredClone(doc);
  const problems: SanitizeProblem[] = [];
  for (const theme of THEMES) sanitizeStyle(clean.styles[theme], theme, opts, problems);

  const features = clean.drawings.reduce((n, l) => n + l.features.length, 0);
  if (features > MAP_LIMITS.featuresPerMap)
    problems.push({
      path: "drawings",
      message: `A map can have up to ${MAP_LIMITS.featuresPerMap} drawn features (this one has ${features})`,
    });

  const ids = new Set<string>();
  clean.drawings.forEach((l, i) => {
    if (ids.has(l.id))
      problems.push({
        path: `drawings[${i}].id`,
        message: `Two draw layers have the id "${l.id}"`,
      });
    ids.add(l.id);
  });

  const bytes = jsonBytes(clean);
  if (bytes > MAP_LIMITS.draftBytes)
    problems.push({
      path: "",
      message: `The map is too big (${Math.ceil(bytes / 1024)} KB; the limit is ${MAP_LIMITS.draftBytes / 1024} KB)`,
    });

  return { doc: clean, problems };
}

/**
 * Cleans a style JSON fetched from the Mapbox Styles API or imported by a user, so it can go in a
 * draft: drops the API's account fields, and the inlined `imports[].data` (Mapbox Standard, often
 * over 1 MB; mapbox-gl fetches it from the import's `url`).
 */
export function cleanImportedStyle(style: StyleSpecification): StyleSpecification {
  const copy = structuredClone(style) as StyleSpecification & Record<string, unknown>;
  for (const key of ["id", "owner", "created", "modified", "visibility", "protected", "draft"])
    delete copy[key];
  if (Array.isArray(copy.imports))
    copy.imports = copy.imports.map((imp) => {
      if (!imp.data || !imp.url) return imp;
      const { data: _data, ...rest } = imp;
      return rest;
    });
  return copy;
}
