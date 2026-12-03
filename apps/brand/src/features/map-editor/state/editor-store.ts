import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from "immer";
import { create } from "zustand";

import type { DocError, MapDoc, Theme } from "@wadzzo/map-style";

/**
 * The map editor's state (docs/map-editor §8.6). Every change to the document goes through
 * `apply(recipe, { coalesceKey })`, which records immer patches for undo / redo. Changes with the
 * same coalesceKey within COALESCE_MS are one undo step (slider and colour drags).
 */

enablePatches();

export const COALESCE_MS = 500;
export const HISTORY_LIMIT = 200;

export type DrawTool =
  | "select"
  | "point"
  | "linestring"
  | "polygon"
  | "rectangle"
  | "circle"
  | "freehand"
  | "text"
  | "inspect";

export type Selection =
  | { kind: null }
  | { kind: "layer"; id: string }
  /** An imported basemap (its config), or "base" for a classic style's own look. */
  | { kind: "import"; id: string }
  /** One part of an imported basemap (Place labels, Land & water…), as Studio lists them. */
  | { kind: "component"; importId: string; id: string }
  | { kind: "drawLayer"; id: string }
  | { kind: "feature"; id: string; featureId: string }
  | { kind: "source"; id: string };

export type SaveState = "idle" | "saving" | "saved" | "error" | "conflict" | "offline";

type Step = { patches: Patch[]; inverse: Patch[]; key?: string; at: number };

export type EditorState = {
  mapId: string | null;
  doc: MapDoc | null;
  /** The server's draftRev the doc was last saved as (or loaded at). */
  rev: number;
  theme: Theme;
  selection: Selection;
  tool: DrawTool;
  past: Step[];
  future: Step[];
  /** Bumped on every change; `savedVersion` is the one the last successful save sent. */
  version: number;
  savedVersion: number;
  saveState: SaveState;
  savedAt: number | null;
  errors: DocError[];
  /** Simple mode: style changes go to light and dark together. */
  linkThemes: boolean;
  /** The draw layer the drawing tools edit (shown by terra-draw instead of the style). */
  drawLayerId: string | null;
  /**
   * What the map shows instead of `doc` while someone reviews changes they haven't accepted yet
   * (Ask AI). Never saved and not in undo history.
   */
  preview: MapDoc | null;

  init: (input: { mapId: string; doc: MapDoc; rev: number }) => void;
  apply: (recipe: (doc: Draft<MapDoc>) => void, opts?: { coalesceKey?: string }) => void;
  undo: () => void;
  redo: () => void;
  setTheme: (theme: Theme) => void;
  select: (selection: Selection) => void;
  setTool: (tool: DrawTool) => void;
  /** A save started for `version`. */
  saving: () => void;
  saved: (rev: number, version: number) => void;
  saveFailed: (state: "error" | "conflict" | "offline") => void;
  /** Replaces the doc from the server (reload after a conflict, revert): history is cleared. */
  replace: (doc: MapDoc, rev: number) => void;
  setErrors: (errors: DocError[]) => void;
  setLinkThemes: (linked: boolean) => void;
  setDrawLayer: (id: string | null) => void;
  setPreview: (doc: MapDoc | null) => void;
};

export const isDirty = (s: Pick<EditorState, "version" | "savedVersion">) =>
  s.version !== s.savedVersion;

const now = () => Date.now();

export const useEditor = create<EditorState>()((set, get) => ({
  mapId: null,
  doc: null,
  rev: 0,
  theme: "light",
  selection: { kind: null },
  tool: "select",
  past: [],
  future: [],
  version: 0,
  savedVersion: 0,
  saveState: "idle",
  savedAt: null,
  errors: [],
  linkThemes: false,
  drawLayerId: null,
  preview: null,

  init: ({ mapId, doc, rev }) =>
    set({
      mapId,
      doc,
      rev,
      selection: { kind: null },
      tool: "select",
      drawLayerId: null,
      preview: null,
      past: [],
      future: [],
      version: 0,
      savedVersion: 0,
      saveState: "idle",
      savedAt: null,
      errors: [],
    }),

  apply: (recipe, opts = {}) => {
    const { doc, past, version } = get();
    if (!doc) return;
    const [next, patches, inverse] = produceWithPatches(doc, recipe);
    if (!patches.length) return;
    const last = past.at(-1);
    const at = now();
    let nextPast: Step[];
    if (opts.coalesceKey && last?.key === opts.coalesceKey && at - last.at < COALESCE_MS) {
      // One undo step: forward patches in order, inverse patches in reverse order.
      nextPast = [
        ...past.slice(0, -1),
        {
          patches: [...last.patches, ...patches],
          inverse: [...inverse, ...last.inverse],
          key: opts.coalesceKey,
          at,
        },
      ];
    } else {
      nextPast = [...past, { patches, inverse, key: opts.coalesceKey, at }].slice(-HISTORY_LIMIT);
    }
    set({ doc: next, past: nextPast, future: [], version: version + 1 });
  },

  undo: () => {
    const { doc, past, future, version } = get();
    const step = past.at(-1);
    if (!doc || !step) return;
    set({
      doc: applyPatches(doc, step.inverse),
      past: past.slice(0, -1),
      future: [...future, { ...step, key: undefined }],
      version: version + 1,
    });
  },

  redo: () => {
    const { doc, past, future, version } = get();
    const step = future.at(-1);
    if (!doc || !step) return;
    set({
      doc: applyPatches(doc, step.patches),
      past: [...past, { ...step, key: undefined }],
      future: future.slice(0, -1),
      version: version + 1,
    });
  },

  setTheme: (theme) => set({ theme }),
  // Selecting a draw layer or one of its features makes it the one the tools edit.
  select: (selection) =>
    set(
      selection.kind === "drawLayer" || selection.kind === "feature"
        ? { selection, drawLayerId: selection.id }
        : { selection },
    ),
  setTool: (tool) => set({ tool }),

  saving: () => set({ saveState: "saving" }),
  saved: (rev, version) => set({ rev, savedVersion: version, saveState: "saved", savedAt: now() }),
  saveFailed: (saveState) => set({ saveState }),

  replace: (doc, rev) => {
    const { version } = get();
    set({
      doc,
      rev,
      past: [],
      future: [],
      version: version + 1,
      savedVersion: version + 1,
      saveState: "saved",
      savedAt: now(),
      selection: { kind: null },
    });
  },
  setErrors: (errors) => set({ errors }),
  setLinkThemes: (linkThemes) => set({ linkThemes }),
  setDrawLayer: (drawLayerId) => set({ drawLayerId }),
  setPreview: (preview) => set({ preview }),
}));
