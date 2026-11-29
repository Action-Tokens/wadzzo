"use client";

import {
  Database,
  FileJson,
  Grid3x3,
  Image as ImageIcon,
  Mountain,
  Plus,
  Trash2,
} from "lucide-react";
import { useState, type ComponentType } from "react";
import toast from "react-hot-toast";

import {
  listSources,
  makeSource,
  removeSource,
  renameSource,
  sourceInputOf,
  type SourceInput,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import { Input } from "@wadzzo/ui/poster/fields";

import { AddLayerDialog } from "../layers/add-layer-dialog";
import { useEditor } from "../state/editor-store";
import { AddSourceDialog } from "./add-source-dialog";
import { addressProblem, applyToBoth, SourceFields } from "./source-form";

export const SOURCE_ICON: Record<string, ComponentType<{ className?: string }>> = {
  vector: Grid3x3,
  raster: ImageIcon,
  "raster-dem": Mountain,
  geojson: FileJson,
};

/** The sidebar's Data tab: the map's sources, what uses each, and "+ Add source". */
export function SourcesPanel() {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const selection = useEditor((s) => s.selection);
  const select = useEditor((s) => s.select);
  const [adding, setAdding] = useState(false);
  const rows = style ? listSources(style) : [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between border-b px-3">
        <span className="text-muted-foreground text-[12px]">
          {rows.length} source{rows.length === 1 ? "" : "s"}
        </span>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="bg-primary text-primary-foreground flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold"
        >
          <Plus className="size-3.5" /> Add source
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {rows.length === 0 ? (
          <div className="text-muted-foreground px-3 py-8 text-center text-sm">
            <Database className="mx-auto mb-2 size-6 opacity-40" />
            This map has no data of its own: everything comes from the basemap. Add a source to draw
            your own layers.
          </div>
        ) : (
          <ul className="space-y-0.5">
            {rows.map((r) => {
              const Icon = SOURCE_ICON[r.type] ?? Database;
              const on = selection.kind === "source" && selection.id === r.id;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => select(on ? { kind: null } : { kind: "source", id: r.id })}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-md p-1.5 text-left",
                      on ? "bg-primary/15" : "hover:bg-foreground/5",
                    )}
                  >
                    <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs font-semibold">{r.id}</span>
                      <span className="text-muted-foreground block truncate text-[11px]">
                        {r.address || r.type}
                      </span>
                    </span>
                    <span className="text-muted-foreground shrink-0 text-[11px]">
                      {r.users.length ? `${r.users.length} layer${r.users.length === 1 ? "" : "s"}` : "unused"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <AddSourceDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}

/** A source's properties: name, where the data comes from, what uses it, add a layer, delete. */
export function SourcePanel({ id }: { id: string }) {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const select = useEditor((s) => s.select);
  const spec = style?.sources[id];
  const row = style ? listSources(style).find((r) => r.id === id) : undefined;
  const start = spec ? sourceInputOf(spec) : null;
  const [name, setName] = useState(id);
  const [input, setInput] = useState<SourceInput | null>(start);
  const [host, setHost] = useState<string | null>(null);
  const [addingLayer, setAddingLayer] = useState(false);
  if (!spec || !row) return null;

  const made = input ? makeSource(input) : null;
  const problem = input
    ? (addressProblem(input, host) ?? ("reason" in made! ? made.reason : null))
    : null;
  const changed = input && JSON.stringify(input) !== JSON.stringify(start);

  const rename = () => {
    const to = name.trim();
    if (to === id) return;
    let reason: string | null = null;
    applyToBoth((s) => {
      if (s.sources[id]) reason = renameSource(s, id, to) ?? reason;
    });
    if (reason) {
      toast.error(reason);
      setName(id);
      return;
    }
    select({ kind: "source", id: to });
  };

  const save = () => {
    if (!made || !("spec" in made) || problem) return;
    // Both themes, where the source has the same data (it can differ, e.g. light-v11 / dark-v11).
    const before = JSON.stringify(spec);
    const { theme } = useEditor.getState();
    useEditor.getState().apply((d) => {
      for (const t of ["light", "dark"] as const) {
        const s = d.styles[t];
        if (t === theme || JSON.stringify(s.sources[id]) === before)
          s.sources[id] = JSON.parse(JSON.stringify(made.spec)) as typeof spec;
      }
    });
    toast.success("Source updated");
  };

  const remove = () => {
    let reason: string | null = null;
    applyToBoth((s) => {
      if (s.sources[id]) reason = removeSource(s, id) ?? reason;
    });
    if (reason) toast.error(reason);
    else select({ kind: null });
  };

  return (
    <div className="space-y-5 p-3 text-sm">
      <section className="space-y-1.5">
        <h3 className="text-[11px] font-bold tracking-wide uppercase">Name</h3>
        <Input
          aria-label="Source name"
          value={name}
          className="font-mono text-xs"
          onChange={(e) => setName(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === "Enter") rename();
          }}
        />
        <p className="text-muted-foreground text-[11px]">Layers using it follow the new name.</p>
      </section>

      <section className="space-y-2">
        <h3 className="text-[11px] font-bold tracking-wide uppercase">Data</h3>
        {input ? (
          <>
            <SourceFields value={input} onChange={setInput} kindLocked onUploadedHost={setHost} />
            {problem && changed && <p className="text-xs text-red-500">{problem}</p>}
            <button
              type="button"
              disabled={!changed || Boolean(problem)}
              onClick={save}
              className="bg-primary text-primary-foreground w-full rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
            >
              Save data
            </button>
          </>
        ) : (
          <p className="text-muted-foreground font-mono text-[11px] break-all">
            {row.type} · {row.address || "edit it in the layer's JSON"}
          </p>
        )}
      </section>

      <section className="space-y-1.5">
        <h3 className="text-[11px] font-bold tracking-wide uppercase">Used by</h3>
        {row.users.length ? (
          <ul className="space-y-0.5">
            {row.users.map((u) => (
              <li key={u}>
                {u === "terrain" ? (
                  <span className="text-muted-foreground px-1.5 text-xs">3D terrain (Global)</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => select({ kind: "layer", id: u })}
                    className="hover:bg-foreground/5 w-full rounded-md px-1.5 py-1 text-left font-mono text-xs"
                  >
                    {u}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-xs">No layer draws this data yet.</p>
        )}
        <button
          type="button"
          onClick={() => setAddingLayer(true)}
          className="hover:bg-foreground/5 flex w-full items-center justify-center gap-1 rounded-md border px-3 py-1.5 text-xs font-semibold"
        >
          <Plus className="size-3.5" /> Add a layer from this data
        </button>
      </section>

      <button
        type="button"
        disabled={row.users.length > 0}
        title={row.users.length ? "Remove the layers using it first" : undefined}
        onClick={remove}
        className="hover:bg-destructive/10 text-destructive flex w-full items-center justify-center gap-1 rounded-md border px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
      >
        <Trash2 className="size-3.5" /> Delete source
      </button>
      <AddLayerDialog
        key={addingLayer ? "open" : "closed"}
        open={addingLayer}
        onOpenChange={setAddingLayer}
        initialSource={id}
      />
    </div>
  );
}
