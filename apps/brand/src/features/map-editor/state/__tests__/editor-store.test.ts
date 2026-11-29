import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MapDoc } from "@wadzzo/map-style";

import { COALESCE_MS, HISTORY_LIMIT, isDirty, useEditor } from "../editor-store";

const doc = (): MapDoc => ({
  schema: 1,
  template: "streets",
  styles: {
    light: {
      version: 8,
      sources: {},
      layers: [{ id: "bg", type: "background", paint: { "background-color": "#000" } }],
    },
    dark: { version: 8, sources: {}, layers: [] },
  },
  drawings: [],
});

const bg = () =>
  (useEditor.getState().doc!.styles.light.layers[0] as unknown as { paint: Record<string, string> })
    .paint["background-color"];
const setBg = (c: string, coalesceKey?: string) =>
  useEditor.getState().apply(
    (d) => {
      (d.styles.light.layers[0] as unknown as { paint: Record<string, string> }).paint[
        "background-color"
      ] = c;
    },
    { coalesceKey },
  );

beforeEach(() => {
  vi.useFakeTimers();
  useEditor.getState().init({ mapId: "m1", doc: doc(), rev: 3 });
});
afterEach(() => vi.useRealTimers());

describe("editor store", () => {
  it("undoes and redoes a change", () => {
    setBg("#111");
    expect(bg()).toBe("#111");
    useEditor.getState().undo();
    expect(bg()).toBe("#000");
    useEditor.getState().redo();
    expect(bg()).toBe("#111");
  });

  it("merges changes with the same key within the window into one step (a drag)", () => {
    setBg("#111", "bg");
    vi.advanceTimersByTime(100);
    setBg("#222", "bg");
    vi.advanceTimersByTime(100);
    setBg("#333", "bg");
    expect(useEditor.getState().past).toHaveLength(1);
    useEditor.getState().undo();
    expect(bg()).toBe("#000");
  });

  it("starts a new step after the window or with another key", () => {
    setBg("#111", "bg");
    vi.advanceTimersByTime(COALESCE_MS + 1);
    setBg("#222", "bg");
    setBg("#333", "other");
    expect(useEditor.getState().past).toHaveLength(3);
    useEditor.getState().undo();
    expect(bg()).toBe("#222");
  });

  it("a new change clears redo", () => {
    setBg("#111");
    useEditor.getState().undo();
    setBg("#999");
    expect(useEditor.getState().future).toHaveLength(0);
  });

  it("ignores no-op changes and caps history", () => {
    useEditor.getState().apply(() => undefined);
    expect(useEditor.getState().past).toHaveLength(0);
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) setBg(`#${String(i).padStart(6, "0")}`);
    expect(useEditor.getState().past).toHaveLength(HISTORY_LIMIT);
  });

  it("tracks unsaved changes by version", () => {
    expect(isDirty(useEditor.getState())).toBe(false);
    setBg("#111");
    const v = useEditor.getState().version;
    expect(isDirty(useEditor.getState())).toBe(true);
    useEditor.getState().saving();
    setBg("#222"); // typed while saving
    useEditor.getState().saved(4, v);
    expect(useEditor.getState().rev).toBe(4);
    expect(isDirty(useEditor.getState())).toBe(true);
  });

  it("replace loads a server doc and clears history", () => {
    setBg("#111");
    useEditor.getState().replace(doc(), 9);
    expect(bg()).toBe("#000");
    expect(useEditor.getState()).toMatchObject({ rev: 9, past: [], future: [] });
    expect(isDirty(useEditor.getState())).toBe(false);
  });
});
