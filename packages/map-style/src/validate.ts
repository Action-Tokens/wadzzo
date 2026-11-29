import { validate as validateSpec } from "@mapbox/mapbox-gl-style-spec";
import type { StyleSpecification } from "@mapbox/mapbox-gl-style-spec";

import { buildStyle } from "./build";
import type { MapDoc, Theme } from "./doc";
import { THEMES } from "./doc";

/**
 * Mapbox style-spec checks (docs/map-editor §5.4). Drafts may contain errors; publishing is
 * blocked while there are any.
 */

export type StyleError = { path: string; message: string };
export type DocError = StyleError & { theme: Theme };

/** Spec errors of one style, as `{ path: "layers[3].paint.fill-color", message }`. */
export function validateStyle(style: StyleSpecification): StyleError[] {
  let raw: { message: string }[];
  try {
    raw = validateSpec(style) as { message: string }[];
  } catch (error) {
    return [{ path: "", message: error instanceof Error ? error.message : String(error) }];
  }
  return raw.map(({ message }) => {
    const at = message.indexOf(": ");
    // "layers[2].paint.fill-color: color expected, …" — the path has no spaces.
    if (at > 0 && !message.slice(0, at).includes(" "))
      return { path: message.slice(0, at), message: message.slice(at + 2) };
    return { path: "", message };
  });
}

/** Errors of both themes, checked on what viewers will load (drawn content included). */
export function validateDoc(doc: MapDoc): DocError[] {
  return THEMES.flatMap((theme) =>
    validateStyle(buildStyle(doc, theme)).map((e) => ({ theme, ...e })),
  );
}
