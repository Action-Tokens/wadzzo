"use client";

import type { Draft } from "immer";

import type { StyleSpecification, Theme } from "@wadzzo/map-style";
import { THEMES } from "@wadzzo/map-style";

import { useEditor } from "../state/editor-store";

/**
 * Edits the current theme's style (or both themes when "light and dark together" is on).
 * `key` names the control: changes to the same control within 500 ms are one undo step.
 */
export function useStyleEdit() {
  const apply = useEditor((s) => s.apply);
  const theme = useEditor((s) => s.theme);
  const linked = useEditor((s) => s.linkThemes);
  return (key: string, recipe: (style: StyleSpecification, theme: Theme) => void) => {
    const themes = linked ? THEMES : [theme];
    apply(
      (doc) => {
        for (const t of themes) recipe(doc.styles[t], t);
      },
      { coalesceKey: `${linked ? "both" : theme}:${key}` },
    );
  };
}
