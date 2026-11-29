"use client";

import { Braces, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import {
  FILTER_OPS,
  parseFilter,
  setLayerFilter,
  setLayerSource,
  setLayerType,
  setLayerZoomRange,
  THEMES,
  writeFilter,
  type Condition,
  type FilterForm,
  type FilterOp,
  type FilterValue,
  type LayerSpecification,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";

import { LAYER_TYPE_ICON, LAYER_TYPE_LABEL } from "../layers/layer-icons";
import { TYPES_FOR, type SourceType } from "../layers/add-layer-dialog";
import { useEditorMap } from "../map-canvas";
import { useEditor } from "../state/editor-store";
import { CodeEditor } from "./property-editor";
import { NumberField, TextField } from "./value-input";

type Fields = Map<string, Set<FilterValue>>;

/** Data fields of a source (a vector tile layer) in the loaded tiles, with up to 50 values each. */
function useSourceFields(source: string | undefined, sourceLayer: string | undefined): Fields {
  const map = useEditorMap();
  return useMemo(() => {
    const fields: Fields = new Map();
    if (!map || !source || !map.getSource(source)) return fields;
    let features: mapboxgl.GeoJSONFeature[] = [];
    try {
      features = map.querySourceFeatures(source, sourceLayer ? { sourceLayer } : {});
    } catch {
      return fields;
    }
    for (const f of features.slice(0, 2000))
      for (const [k, v] of Object.entries(f.properties ?? {})) {
        if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") continue;
        const set = fields.get(k) ?? new Set<FilterValue>();
        if (set.size < 50) set.add(v);
        fields.set(k, set);
      }
    return fields;
  }, [map, source, sourceLayer]);
}

/** The layers inside a vector source (from its TileJSON, once it's loaded). */
function useVectorLayerIds(source: string | undefined): string[] {
  const map = useEditorMap();
  const src = source
    ? (map?.getSource(source) as { vectorLayerIds?: string[] } | undefined)
    : undefined;
  return src?.vectorLayerIds ?? [];
}

/** "12" → 12, "true" → true, anything else stays text. */
function typed(text: string): FilterValue {
  const t = text.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  return text;
}

const GEOMETRY_TYPES = ["Point", "LineString", "Polygon"];

function ConditionRow({
  cond,
  fields,
  onChange,
  onRemove,
  index,
}: {
  cond: Condition;
  fields: Fields;
  onChange: (c: Condition) => void;
  onRemove: () => void;
  index: number;
}) {
  const many = cond.op === "in" || cond.op === "!in";
  const none = cond.op === "has" || cond.op === "!has";
  const listId = `wz-filter-values-${index}`;
  const seen = [...(fields.get(cond.field) ?? [])].map(String);
  const setOp = (op: FilterOp) => {
    const nowMany = op === "in" || op === "!in";
    const value = cond.value;
    const next: Condition = { field: cond.field, op };
    if (op !== "has" && op !== "!has")
      next.value = nowMany
        ? Array.isArray(value)
          ? value
          : value === undefined
            ? []
            : [value]
        : Array.isArray(value)
          ? (value[0] ?? "")
          : (value ?? "");
    onChange(next);
  };
  return (
    <li className="bg-surface-2/60 space-y-1.5 rounded-md border p-2">
      <div className="flex items-center gap-1.5">
        <Select value={cond.field} onValueChange={(field) => onChange({ ...cond, field })}>
          <SelectTrigger
            aria-label={`Field of condition ${index + 1}`}
            className="h-8 min-w-0 flex-1 font-mono text-xs"
          >
            <SelectValue placeholder="Pick a field" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="$type">Geometry type</SelectItem>
            {[...new Set([cond.field, ...fields.keys()])]
              .filter((f) => f && f !== "$type")
              .sort()
              .map((f) => (
                <SelectItem key={f} value={f} className="font-mono">
                  {f}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <button
          type="button"
          aria-label={`Remove condition ${index + 1}`}
          onClick={onRemove}
          className="text-muted-foreground hover:text-foreground grid size-7 shrink-0 place-items-center rounded"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
      <Select value={cond.op} onValueChange={(op) => setOp(op as FilterOp)}>
        <SelectTrigger
          aria-label={`Operator of condition ${index + 1}`}
          className="h-8 w-full text-xs"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FILTER_OPS.map((o) => (
            <SelectItem key={o.op} value={o.op}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!none &&
        (cond.field === "$type" && !many ? (
          <Select
            value={String(cond.value ?? "")}
            onValueChange={(v) => onChange({ ...cond, value: v })}
          >
            <SelectTrigger
              aria-label={`Value of condition ${index + 1}`}
              className="h-8 w-full text-xs"
            >
              <SelectValue placeholder="Pick a type" />
            </SelectTrigger>
            <SelectContent>
              {GEOMETRY_TYPES.map((g) => (
                <SelectItem key={g} value={g}>
                  {g}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <>
            <TextField
              label={`Value of condition ${index + 1}`}
              value={Array.isArray(cond.value) ? cond.value.join(", ") : String(cond.value ?? "")}
              placeholder={many ? "park, garden" : "value"}
              mono
              onChange={(t) =>
                onChange({
                  ...cond,
                  value: many
                    ? t
                        .split(",")
                        .map((x) => x.trim())
                        .filter(Boolean)
                        .map(typed)
                    : typed(t),
                })
              }
            />
            {seen.length > 0 && (
              <div className="flex flex-wrap gap-1" id={listId}>
                {seen.slice(0, 12).map((v) => (
                  <button
                    key={v}
                    type="button"
                    title={many ? `Add ${v}` : `Use ${v}`}
                    onClick={() => {
                      const value = typed(v);
                      if (!many) return onChange({ ...cond, value });
                      const list = Array.isArray(cond.value) ? cond.value : [];
                      if (!list.includes(value)) onChange({ ...cond, value: [...list, value] });
                    }}
                    className="hover:bg-foreground/5 rounded border px-1.5 py-0.5 font-mono text-[11px]"
                  >
                    {v}
                  </button>
                ))}
              </div>
            )}
          </>
        ))}
    </li>
  );
}

/**
 * Studio's Select data tab: where the layer's data comes from (source, layer in the tiles), what
 * it draws (type), at which zooms, and which features (the filter).
 */
export function SelectData({ layer }: { layer: LayerSpecification }) {
  const apply = useEditor((s) => s.apply);
  const sources = useEditor((s) => s.doc?.styles[s.theme].sources) ?? {};
  const onStandard = useEditor((s) => Boolean(s.doc?.styles[s.theme].imports?.length));
  const id = layer.id;
  const anyLayer: {
    source?: unknown;
    "source-layer"?: string;
    filter?: unknown;
    minzoom?: number;
    maxzoom?: number;
    slot?: string;
  } = layer;
  const source = typeof anyLayer.source === "string" ? anyLayer.source : undefined;
  const sourceLayer = anyLayer["source-layer"];
  const sourceType = (source ? sources[source]?.type : "none") as SourceType | undefined;
  const fields = useSourceFields(source, sourceLayer);
  const vectorLayers = useVectorLayerIds(source);
  const form = parseFilter(anyLayer.filter);
  const [code, setCode] = useState(form === null);
  const showCode = code || form === null;

  /** Data edits change the layer in light and dark alike. */
  const onBoth = (op: (s: StyleSpecification) => void) =>
    apply((d) => {
      for (const t of THEMES) op(d.styles[t]);
    });
  const setForm = (next: FilterForm) => onBoth((s) => setLayerFilter(s, id, writeFilter(next)));
  const ownSources = Object.entries(sources).filter(([s]) => !s.startsWith("wz-draw-"));
  const types = sourceType ? (TYPES_FOR[sourceType] ?? [layer.type]) : [layer.type];

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 text-sm">
      {layer.type !== "background" && layer.type !== "sky" && (
        <section className="space-y-2">
          <h3 className="text-[11px] font-bold tracking-wide uppercase">Data source</h3>
          <Select
            value={source ?? ""}
            onValueChange={(s) => onBoth((st) => setLayerSource(st, id, s, undefined))}
          >
            <SelectTrigger aria-label="Source" className="h-8 w-full font-mono text-xs">
              <SelectValue placeholder="Pick a source" />
            </SelectTrigger>
            <SelectContent>
              {ownSources.map(([s, spec]) => (
                <SelectItem key={s} value={s} className="font-mono">
                  {s} <span className="text-muted-foreground">· {spec.type}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {sourceType === "vector" && (
            <div className="space-y-1">
              <p className="text-muted-foreground text-[11px]">Layer in the tiles</p>
              {vectorLayers.length ? (
                <Select
                  value={sourceLayer ?? ""}
                  onValueChange={(sl) => onBoth((st) => setLayerSource(st, id, source!, sl))}
                >
                  <SelectTrigger
                    aria-label="Layer in the tiles"
                    className="h-8 w-full font-mono text-xs"
                  >
                    <SelectValue placeholder="Pick a layer" />
                  </SelectTrigger>
                  <SelectContent>
                    {vectorLayers.map((v) => (
                      <SelectItem key={v} value={v} className="font-mono">
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <TextField
                  label="Layer in the tiles"
                  value={sourceLayer ?? ""}
                  mono
                  onChange={(sl) =>
                    onBoth((st) => setLayerSource(st, id, source!, sl.trim() || undefined))
                  }
                />
              )}
            </div>
          )}
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-[11px] font-bold tracking-wide uppercase">Type</h3>
        <div className="grid grid-cols-3 gap-1.5">
          {types.map((t) => {
            const Icon = LAYER_TYPE_ICON[t] ?? LAYER_TYPE_ICON.fill!;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={layer.type === t}
                onClick={() => onBoth((s) => setLayerType(s, id, t))}
                className={cn(
                  "flex items-center gap-1.5 rounded-md border-2 px-2 py-1.5 text-xs",
                  layer.type === t
                    ? "border-primary bg-primary/10 font-semibold"
                    : "hover:border-foreground/30",
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{LAYER_TYPE_LABEL[t] ?? t}</span>
              </button>
            );
          })}
        </div>
        {types.length > 1 && (
          <p className="text-muted-foreground text-[11px]">
            Changing type keeps the style properties both types share.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-[11px] font-bold tracking-wide uppercase">Zoom extent</h3>
        <div className="flex items-center gap-2 text-xs">
          <NumberField
            label="Shows from zoom"
            value={anyLayer.minzoom ?? 0}
            min={0}
            max={24}
            onChange={(n) => onBoth((s) => setLayerZoomRange(s, id, n, anyLayer.maxzoom))}
            className="w-16"
          />
          <span className="text-muted-foreground">to</span>
          <NumberField
            label="Shows up to zoom"
            value={anyLayer.maxzoom ?? 24}
            min={0}
            max={24}
            onChange={(n) => onBoth((s) => setLayerZoomRange(s, id, anyLayer.minzoom, n))}
            className="w-16"
          />
        </div>
        <div className="bg-surface-2 relative h-2 rounded-full" aria-hidden>
          <span
            className="bg-primary absolute inset-y-0 rounded-full"
            style={{
              left: `${((anyLayer.minzoom ?? 0) / 24) * 100}%`,
              right: `${100 - ((anyLayer.maxzoom ?? 24) / 24) * 100}%`,
            }}
          />
        </div>
      </section>

      {onStandard && (
        <section className="space-y-2">
          <h3 className="text-[11px] font-bold tracking-wide uppercase">Slot in the basemap</h3>
          <Segmented
            label="Slot in the basemap"
            value={anyLayer.slot ?? "none"}
            options={[
              { id: "none", label: "Top" },
              { id: "top", label: "Labels" },
              { id: "middle", label: "Middle" },
              { id: "bottom", label: "Bottom" },
            ]}
            onChange={(v) =>
              onBoth((s) => {
                const l = s.layers.find((x) => x.id === id) as { slot?: string } | undefined;
                if (!l) return;
                if (v === "none") delete l.slot;
                else l.slot = v;
              })
            }
          />
          <p className="text-muted-foreground text-[11px] leading-snug">
            Where this layer sits in the basemap: Bottom is above land and water but under roads,
            Middle above roads but under 3D buildings, Labels just under place labels, Top above
            everything.
          </p>
        </section>
      )}

      {layer.type !== "background" && layer.type !== "sky" && (
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="flex-1 text-[11px] font-bold tracking-wide uppercase">Filter</h3>
            <button
              type="button"
              aria-pressed={showCode}
              disabled={form === null}
              title={form === null ? "This filter can only be edited as code" : "Edit as code"}
              aria-label="Edit filter as code"
              onClick={() => setCode((c) => !c)}
              className={cn(
                "grid size-7 place-items-center rounded-md disabled:opacity-60",
                showCode ? "bg-primary/15" : "text-muted-foreground hover:bg-foreground/5",
              )}
            >
              <Braces className="size-4" />
            </button>
          </div>
          {showCode ? (
            <>
              {form === null && (
                <p className="rounded-md bg-amber-500/15 p-2 text-[11px] leading-snug">
                  This filter uses expressions the form can&apos;t show; edit it as code.
                </p>
              )}
              <CodeEditor
                value={anyLayer.filter}
                onChange={(f) => onBoth((s) => setLayerFilter(s, id, f))}
              />
            </>
          ) : (
            form && (
              <>
                {form.conditions.length > 1 && (
                  <div className="flex items-center gap-2 text-xs">
                    Show features matching
                    <Segmented
                      label="Combine conditions"
                      value={form.combine}
                      options={[
                        { id: "all", label: "All" },
                        { id: "any", label: "Any" },
                      ]}
                      onChange={(combine) => setForm({ ...form, combine })}
                    />
                  </div>
                )}
                {!form.conditions.length && (
                  <p className="text-muted-foreground text-xs">
                    Every feature in the data is shown.
                  </p>
                )}
                <ul className="space-y-1.5">
                  {form.conditions.map((c, i) => (
                    <ConditionRow
                      key={i}
                      index={i}
                      cond={c}
                      fields={fields}
                      onChange={(next) =>
                        setForm({
                          ...form,
                          conditions: form.conditions.map((x, j) => (j === i ? next : x)),
                        })
                      }
                      onRemove={() =>
                        setForm({ ...form, conditions: form.conditions.filter((_, j) => j !== i) })
                      }
                    />
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => {
                    const field = fields.has("class")
                      ? "class"
                      : ([...fields.keys()][0] ?? "$type");
                    const first = [...(fields.get(field) ?? [])][0];
                    setForm({
                      ...form,
                      conditions: [
                        ...form.conditions,
                        {
                          field,
                          op: "==",
                          value: field === "$type" ? "Polygon" : (first ?? ""),
                        },
                      ],
                    });
                  }}
                  className="text-primary flex items-center gap-1 text-xs font-semibold hover:underline"
                >
                  <Plus className="size-3.5" /> Add condition
                </button>
              </>
            )
          )}
        </section>
      )}
    </div>
  );
}
