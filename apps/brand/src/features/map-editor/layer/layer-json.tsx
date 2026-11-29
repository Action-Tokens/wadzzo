"use client";

import { useState } from "react";

import { THEMES, type LayerSpecification } from "@wadzzo/map-style";

import { useEditor } from "../state/editor-store";

/** Keys both themes must share: the layer's structure (style properties may differ). */
const SHARED = ["type", "source", "source-layer", "filter", "minzoom", "maxzoom", "slot"] as const;

/**
 * The layer as JSON (Studio's layer code view). Applying replaces the layer in the map being
 * edited (or both with "Both" on); its structure (type, data, filter, zoom) is kept in step in
 * the other one. The id can't change here: rename from the header.
 */
export function LayerJson({ layer }: { layer: LayerSpecification }) {
  const json = JSON.stringify(layer, null, 2);
  const [text, setText] = useState(json);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(json);
  if (seen !== json) {
    setSeen(json);
    setText(json);
    setError(null);
  }
  const dirty = text !== json;

  const apply = () => {
    let next: LayerSpecification;
    try {
      next = JSON.parse(text) as LayerSpecification;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not valid JSON");
      return;
    }
    if (!next || typeof next !== "object" || Array.isArray(next))
      return setError("A layer is a JSON object");
    if (next.id !== layer.id) return setError(`Keep "id": "${layer.id}" (rename from the header)`);
    if (typeof next.type !== "string") return setError(`A layer needs a "type"`);
    setError(null);
    const { theme, linkThemes } = useEditor.getState();
    useEditor.getState().apply((d) => {
      for (const t of THEMES) {
        const list = d.styles[t].layers;
        const at = list.findIndex((l) => l.id === layer.id);
        if (at < 0) continue;
        if (t === theme || linkThemes) {
          list[at] = JSON.parse(text) as LayerSpecification;
          continue;
        }
        const other = list[at] as unknown as Record<string, unknown>;
        const src = next as unknown as Record<string, unknown>;
        for (const k of SHARED)
          if (k in src) other[k] = JSON.parse(JSON.stringify(src[k]));
          else delete other[k];
      }
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
      <textarea
        aria-label="Layer JSON"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) apply();
        }}
        className="bg-surface-2 focus:border-primary min-h-0 w-full flex-1 resize-none rounded-md border border-transparent p-2 font-mono text-[11px] leading-relaxed focus:outline-none"
      />
      {error && <p className="text-[11px] text-red-500">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        <span className="text-muted-foreground mr-auto text-[11px]">⌘↵ applies</span>
        <button
          type="button"
          disabled={!dirty}
          onClick={() => {
            setText(json);
            setError(null);
          }}
          className="hover:bg-foreground/5 rounded-md px-2 py-1 text-xs disabled:opacity-40"
        >
          Revert
        </button>
        <button
          type="button"
          disabled={!dirty}
          onClick={apply}
          className="bg-primary text-primary-foreground rounded-md px-3 py-1 text-xs font-semibold disabled:opacity-40"
        >
          Apply
        </button>
      </div>
    </div>
  );
}
