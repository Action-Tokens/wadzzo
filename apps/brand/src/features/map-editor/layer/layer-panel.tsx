"use client";

import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import toast from "react-hot-toast";

import {
  getLayerProperty,
  layerPropertySpecs,
  parsePropValue,
  propertyLabel,
  renameLayer,
  setLayerProperty,
  THEMES,
  type PropSpec,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";

import { LAYER_TYPE_ICON } from "../layers/layer-icons";
import { useStyleEdit } from "../simple/use-style-edit";
import { useEditor } from "../state/editor-store";
import { ThemeScope } from "../ui/theme-scope";
import { PropertyEditor } from "./property-editor";
import { LayerJson } from "./layer-json";
import { SelectData } from "./select-data";
import { formatValue, TextField } from "./value-input";

/** What a property is set to, in a few words (and a swatch for colours). */
function Summary({ spec, value }: { spec: PropSpec; value: unknown }) {
  const pv = parsePropValue(value, spec);
  const muted = "text-muted-foreground";
  if (pv.mode === "zoom")
    return <span className="text-sky-600 dark:text-sky-400">Zoom · {pv.stops.length} stops</span>;
  if (pv.mode === "match" || pv.mode === "range")
    return (
      <span className="text-violet-600 dark:text-violet-400">
        Data · <span className="font-mono">{pv.field}</span>
      </span>
    );
  if (pv.mode === "expression") return <span className="text-amber-600">Expression</span>;
  const v = pv.mode === "value" ? pv.value : spec.default;
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", pv.mode === "default" && muted)}>
      {spec.type === "color" && typeof v === "string" && (
        <span
          className="border-foreground/20 size-3.5 shrink-0 rounded-sm border"
          style={{ background: v }}
        />
      )}
      <span className="truncate">{v === undefined ? "–" : formatValue(v, spec)}</span>
    </span>
  );
}

/**
 * A style layer's panel (Studio layout): its name, Select data / Style tabs, and in Style every
 * property of its type. Picking one opens the property editor beside the panel.
 */
export function LayerPanel({ id }: { id: string }) {
  const layer = useEditor((s) => s.doc?.styles[s.theme].layers.find((l) => l.id === id));
  const select = useEditor((s) => s.select);
  const edit = useStyleEdit();
  const [tab, setTab] = useState<"data" | "style" | "json">("style");
  const [open, setOpen] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [onlySet, setOnlySet] = useState(false);
  const specs = useMemo(() => (layer ? layerPropertySpecs(layer.type) : []), [layer?.type]); // eslint-disable-line react-hooks/exhaustive-deps -- by type only
  if (!layer) return null;

  const Icon = LAYER_TYPE_ICON[layer.type] ?? LAYER_TYPE_ICON.fill!;
  const valueOf = (p: PropSpec) => getLayerProperty(layer, p.kind, p.name);
  const q = find.trim().toLowerCase();
  const shown = specs.filter(
    (p) =>
      (!q || p.name.includes(q) || propertyLabel(p.name).toLowerCase().includes(q)) &&
      (!onlySet || valueOf(p) !== undefined),
  );
  const setCount = specs.filter((p) => valueOf(p) !== undefined).length;
  const openSpec = open ? specs.find((p) => p.name === open) : undefined;

  const rename = (next: string) => {
    const name = next.trim();
    if (!name || name === id) return;
    const { doc, apply } = useEditor.getState();
    if (doc && THEMES.some((t) => doc.styles[t].layers.some((l) => l.id === name))) {
      toast.error(`There's already a layer called ${name}`);
      return;
    }
    apply((d) => {
      for (const t of THEMES) renameLayer(d.styles[t], id, name);
    });
    select({ kind: "layer", id: name });
  };

  const setProp = (p: PropSpec, value: unknown) =>
    edit(`${id}:${p.name}`, (s) => void setLayerProperty(s, id, p.kind, p.name, value));

  const group = (kind: "paint" | "layout") => shown.filter((p) => p.kind === kind);

  return (
    <>
      <aside
        aria-label="Properties"
        className="bg-card flex w-80 shrink-0 flex-col border-r shadow-[4px_0_12px_-8px_rgb(0_0_0/0.25)]"
      >
        <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
          <Icon className="text-muted-foreground size-4 shrink-0" />
          <TextField
            key={id}
            label="Layer name"
            value={id}
            onChange={rename}
            mono
            className="h-7 bg-transparent px-1 text-sm font-semibold hover:bg-[var(--color-surface-2,rgba(0,0,0,0.04))]"
          />
          <button
            type="button"
            aria-label="Close"
            onClick={() => select({ kind: null })}
            className="hover:bg-foreground/5 grid size-7 shrink-0 place-items-center rounded-md"
          >
            <X className="size-4" />
          </button>
        </div>
        <ThemeScope />
        <div role="tablist" aria-label="Layer" className="flex shrink-0 gap-4 border-b px-3 pt-2">
          {(
            [
              ["data", "Select data"],
              ["style", "Style"],
              ["json", "JSON"],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "border-b-2 pb-2 text-[13px]",
                tab === t
                  ? "border-foreground font-bold"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "style" ? (
          <>
            <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
              <label className="bg-surface-2 flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2">
                <Search className="text-muted-foreground size-3.5 shrink-0" />
                <input
                  aria-label="Find a property"
                  placeholder="Find a property"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                />
              </label>
              <button
                type="button"
                aria-pressed={onlySet}
                onClick={() => setOnlySet((o) => !o)}
                title="Show only the properties set on this layer"
                className={cn(
                  "h-8 shrink-0 rounded-md border px-2 text-[11px] font-semibold",
                  onlySet ? "border-primary bg-primary/10" : "hover:bg-foreground/5",
                )}
              >
                Set ({setCount})
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pb-3">
              {(["paint", "layout"] as const).map((kind) => {
                const list = group(kind);
                if (!list.length) return null;
                return (
                  <section key={kind}>
                    <h3 className="text-muted-foreground px-3 pt-3 pb-1 text-[11px] font-bold tracking-wide uppercase">
                      {kind === "paint" ? "Appearance" : "Layout"}
                    </h3>
                    <ul>
                      {list.map((p) => {
                        const v = valueOf(p);
                        const on = open === p.name;
                        return (
                          <li key={p.name}>
                            <button
                              type="button"
                              aria-pressed={on}
                              onClick={() => setOpen(on ? null : p.name)}
                              title={p.name}
                              className={cn(
                                "grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-2 px-3 py-1.5 text-left text-[13px]",
                                on ? "bg-primary/15" : "hover:bg-foreground/5",
                              )}
                            >
                              <span className={cn("truncate", v !== undefined && "font-semibold")}>
                                {propertyLabel(p.name)}
                              </span>
                              <span className="min-w-0 truncate text-xs">
                                <Summary spec={p} value={v} />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
              {!shown.length && (
                <p className="text-muted-foreground p-4 text-sm">
                  {onlySet ? "Nothing is set on this layer yet." : "No property matches."}
                </p>
              )}
            </div>
          </>
        ) : tab === "json" ? (
          <LayerJson layer={layer} />
        ) : (
          <SelectData layer={layer} />
        )}
      </aside>
      {tab === "style" && openSpec && (
        <PropertyEditor
          key={`${id}:${openSpec.name}`}
          layerId={id}
          spec={openSpec}
          value={valueOf(openSpec)}
          onChange={(v) => setProp(openSpec, v)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
