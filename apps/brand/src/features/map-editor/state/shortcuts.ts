"use client";

import { useEffect, useRef } from "react";

import { validateDoc } from "@wadzzo/map-style";

import { useEditor, type DrawTool } from "./editor-store";

/** Keys that pick a drawing tool (docs/map-editor §8.6). */
const TOOL_KEYS: Record<string, DrawTool> = {
  v: "select",
  p: "point",
  l: "linestring",
  a: "polygon",
  c: "circle",
  t: "text",
  i: "inspect",
};

const typingIn = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ||
    Boolean(el.closest(".cm-editor")));

export type ShortcutHandlers = {
  saveNow: () => void;
  togglePanel: (side: "left" | "right") => void;
  /** Delete / duplicate the selection (set by the drawing tools). */
  deleteSelection?: () => void;
  duplicateSelection?: () => void;
  showHelp?: () => void;
};

export function useShortcuts(handlers: ShortcutHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const h = ref.current;
      const mod = e.metaKey || e.ctrlKey;
      const s = useEditor.getState();
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        h.saveNow();
        return;
      }
      if (typingIn(e.target)) return;
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && key === "y") {
        e.preventDefault();
        s.redo();
      } else if (mod && key === "d") {
        e.preventDefault();
        h.duplicateSelection?.();
      } else if (mod && key === "/") {
        e.preventDefault();
        h.showHelp?.();
      } else if (mod || e.altKey) {
        return;
      } else if (key === "delete" || key === "backspace") {
        h.deleteSelection?.();
      } else if (key === "escape") {
        if (s.tool !== "select") s.setTool("select");
        else s.select({ kind: null });
      } else if (key === "[") {
        h.togglePanel("left");
      } else if (key === "]") {
        h.togglePanel("right");
      } else if (TOOL_KEYS[key]) {
        s.setTool(TOOL_KEYS[key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Re-checks the draft against the style spec shortly after each change (the status bar's count). */
export function useLiveValidation(delayMs = 800) {
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      const doc = useEditor.getState().doc;
      if (doc) useEditor.getState().setErrors(validateDoc(doc));
    };
    run();
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.doc === prev.doc) return;
      if (t) clearTimeout(t);
      t = setTimeout(run, delayMs);
    });
    return () => {
      unsub();
      if (t) clearTimeout(t);
    };
  }, [delayMs]);
}
