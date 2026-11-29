"use client";

import { Braces, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import {
  parsePropValue,
  propertyLabel,
  startingStops,
  writePropValue,
  type PropSpec,
  type PropValue,
  type Rate,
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

import { useEditorMap } from "../map-canvas";
import { blankValue, formatValue, NumberField, TextField, ValueInput } from "./value-input";

type Mode = "value" | "zoom" | "data";

/** The editor's tab for a stored form ("default" shows the value tab with the default). */
const modeOf = (pv: PropValue): Mode | "code" =>
  pv.mode === "zoom"
    ? "zoom"
    : pv.mode === "match" || pv.mode === "range"
      ? "data"
      : pv.mode === "expression"
        ? "code"
        : "value";

/** One value out of any form, to seed a different form with. */
function sampleOf(pv: PropValue, spec: PropSpec): unknown {
  switch (pv.mode) {
    case "value":
      return pv.value;
    case "zoom":
    case "range":
      return pv.stops[0]?.[1] ?? blankValue(spec);
    case "match":
      return pv.fallback;
    default:
      return blankValue(spec);
  }
}

/** Data fields of the features this layer draws on screen now, with a few values of each. */
function useLayerFields(layerId: string) {
  const map = useEditorMap();
  return useMemo(() => {
    const fields = new Map<string, Set<string | number>>();
    if (!map?.getLayer(layerId)) return fields;
    let features: mapboxgl.GeoJSONFeature[] = [];
    try {
      features = map.queryRenderedFeatures({ layers: [layerId] });
    } catch {
      return fields;
    }
    for (const f of features.slice(0, 500))
      for (const [k, v] of Object.entries(f.properties ?? {})) {
        if (typeof v !== "string" && typeof v !== "number") continue;
        const set = fields.get(k) ?? new Set();
        if (set.size < 50) set.add(v);
        fields.set(k, set);
      }
    return fields;
  }, [map, layerId]);
}

function RateSelect({
  rate,
  onChange,
  smooth,
}: {
  rate: Rate;
  onChange: (r: Rate) => void;
  smooth: boolean;
}) {
  const id = rate.kind;
  return (
    <div className="flex items-center gap-2">
      <Select
        value={id}
        onValueChange={(v) =>
          onChange(
            v === "exponential"
              ? { kind: "exponential", base: 1.5 }
              : v === "step"
                ? { kind: "step" }
                : { kind: "linear" },
          )
        }
      >
        <SelectTrigger aria-label="Rate of change" className="h-8 flex-1 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {smooth && <SelectItem value="linear">Linear</SelectItem>}
          {smooth && <SelectItem value="exponential">Exponential</SelectItem>}
          <SelectItem value="step">Step (jumps at each zoom)</SelectItem>
        </SelectContent>
      </Select>
      {rate.kind === "exponential" && (
        <label className="flex items-center gap-1 text-xs">
          Base
          <NumberField
            label="Exponential base"
            value={rate.base}
            min={0.01}
            onChange={(base) => onChange({ kind: "exponential", base })}
            className="w-16"
          />
        </label>
      )}
    </div>
  );
}

/** A two-column stops table: input (zoom or a data value) → the property's value. */
function StopsTable({
  spec,
  stops,
  onChange,
  inputLabel,
  firstIsBase = false,
  inputMin,
  inputMax,
}: {
  spec: PropSpec;
  stops: [number, unknown][];
  onChange: (s: [number, unknown][]) => void;
  inputLabel: string;
  /** Step by zoom: the first row is the value below the second stop. */
  firstIsBase?: boolean;
  inputMin?: number;
  inputMax?: number;
}) {
  const set = (i: number, next: [number, unknown]) =>
    onChange(stops.map((s, j) => (j === i ? next : s)));
  const add = () => {
    const last = stops.at(-1);
    onChange([
      ...stops,
      [Math.min(inputMax ?? Infinity, (last?.[0] ?? 0) + 2), last?.[1] ?? blankValue(spec)],
    ]);
  };
  return (
    <div className="space-y-1.5">
      <div className="text-muted-foreground grid grid-cols-[4.5rem_1fr_1.75rem] gap-1.5 text-[11px] font-semibold">
        <span>{inputLabel}</span>
        <span>{propertyLabel(spec.name)}</span>
      </div>
      {stops.map(([z, v], i) => (
        <div key={i} className="grid grid-cols-[4.5rem_1fr_1.75rem] items-center gap-1.5">
          {firstIsBase && i === 0 ? (
            <span className="text-muted-foreground text-[11px]">Below {stops[1]?.[0] ?? "…"}</span>
          ) : (
            <NumberField
              label={`${inputLabel} ${i + 1}`}
              value={z}
              min={inputMin}
              max={inputMax}
              onChange={(n) => set(i, [n, v])}
            />
          )}
          <ValueInput
            spec={spec}
            value={v}
            compact
            label={`Value at stop ${i + 1}`}
            onChange={(x) => set(i, [z, x])}
          />
          <button
            type="button"
            aria-label={`Remove stop ${i + 1}`}
            disabled={stops.length <= (firstIsBase ? 2 : 2)}
            onClick={() => onChange(stops.filter((_, j) => j !== i))}
            className="text-muted-foreground hover:text-foreground grid size-7 place-items-center rounded disabled:opacity-30"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="text-primary flex items-center gap-1 text-xs font-semibold hover:underline"
      >
        <Plus className="size-3.5" /> Add stop
      </button>
    </div>
  );
}

/** Picks a data field: the ones seen on screen, or a typed name. */
function FieldPicker({
  value,
  fields,
  onChange,
}: {
  value: string;
  fields: Map<string, Set<string | number>>;
  onChange: (f: string) => void;
}) {
  const names = [...fields.keys()].sort();
  return (
    <div className="space-y-1">
      <TextField
        label="Data field"
        value={value}
        placeholder="e.g. class"
        onChange={onChange}
        mono
      />
      {names.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {names.slice(0, 24).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              className={cn(
                "rounded border px-1.5 py-0.5 font-mono text-[11px]",
                n === value ? "border-primary bg-primary/10" : "hover:bg-foreground/5",
              )}
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The raw expression, editable as JSON. */
export function CodeEditor({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const json = value === undefined ? "" : JSON.stringify(value, null, 2);
  const [text, setText] = useState(json);
  const [error, setError] = useState<string | null>(null);
  // Follow changes made elsewhere (undo, the form): reset the box when the stored value moves.
  const [seen, setSeen] = useState(json);
  if (seen !== json) {
    setSeen(json);
    setText(json);
    setError(null);
  }
  const commit = () => {
    if (text === json) return;
    if (!text.trim()) return onChange(undefined);
    try {
      onChange(JSON.parse(text));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not valid JSON");
    }
  };
  return (
    <div className="space-y-1">
      <textarea
        aria-label="Expression"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) commit();
        }}
        rows={Math.min(18, Math.max(5, text.split("\n").length))}
        className="bg-surface-2 focus:border-primary w-full resize-y rounded-md border border-transparent p-2 font-mono text-[11px] leading-relaxed focus:outline-none"
      />
      {error ? (
        <p className="text-[11px] text-red-500">{error}</p>
      ) : (
        <p className="text-muted-foreground text-[11px]">
          A value or Mapbox expression as JSON. Applies when you leave the box (or ⌘↵).
        </p>
      )}
    </div>
  );
}

/**
 * Studio's property editor, beside the property list: one value, values by zoom (a rate of
 * change and a stops table), or values by a data field (categories or a numeric range); a code
 * view for any expression; and Clear value to go back to the default.
 */
export function PropertyEditor({
  layerId,
  spec,
  value,
  onChange,
  onClose,
}: {
  layerId: string;
  spec: PropSpec;
  value: unknown;
  onChange: (v: unknown) => void;
  onClose: () => void;
}) {
  const pv = parsePropValue(value, spec);
  const stored = modeOf(pv);
  const [code, setCode] = useState(stored === "code");
  // An expression the form can't show opens as code.
  const [seenStored, setSeenStored] = useState(stored);
  if (seenStored !== stored) {
    setSeenStored(stored);
    if (stored === "code") setCode(true);
  }
  const fields = useLayerFields(layerId);
  const label = propertyLabel(spec.name);
  const set = (next: PropValue) => onChange(writePropValue(next));
  const sample = sampleOf(pv, spec);
  const smooth = spec.interpolated;
  const tab: Mode = stored === "code" ? "value" : stored;

  const switchTo = (m: Mode) => {
    if (m === tab && stored !== "code") return;
    if (m === "value") set({ mode: "value", value: sample });
    if (m === "zoom")
      set({
        mode: "zoom",
        rate: smooth ? { kind: "linear" } : { kind: "step" },
        stops: startingStops(sample),
      });
    if (m === "data") {
      const field = fields.has("class") ? "class" : ([...fields.keys()][0] ?? "class");
      const firstValues = [...(fields.get(field) ?? [])];
      set({
        mode: "match",
        field,
        cases: [[firstValues[0] ?? "value 1", sample]],
        fallback: sample,
      });
    }
  };

  const modes: { id: Mode; label: string }[] = [
    { id: "value", label: "Value" },
    ...(spec.zoom ? [{ id: "zoom" as const, label: "Zoom" }] : []),
    ...(spec.data ? [{ id: "data" as const, label: "Data" }] : []),
  ];

  return (
    <aside
      aria-label={`${label} editor`}
      className="bg-card flex w-80 shrink-0 flex-col border-r shadow-[4px_0_12px_-8px_rgb(0_0_0/0.25)]"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-bold">{label}</h2>
        <button
          type="button"
          aria-pressed={code}
          title="Edit as code"
          aria-label="Edit as code"
          onClick={() => setCode((c) => !c)}
          className={cn(
            "grid size-7 place-items-center rounded-md",
            code ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-foreground/5",
          )}
        >
          <Braces className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Close property"
          onClick={onClose}
          className="hover:bg-foreground/5 grid size-7 place-items-center rounded-md"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        <div>
          <p className="font-mono text-[11px]">
            {spec.name} <span className="text-muted-foreground">· {spec.kind}</span>
          </p>
          {spec.doc && (
            <p className="text-muted-foreground mt-1 text-[11px] leading-snug">{spec.doc}</p>
          )}
        </div>

        {code ? (
          <CodeEditor value={value} onChange={onChange} />
        ) : (
          <>
            {stored === "code"
              ? null
              : modes.length > 1 && (
                  <Segmented
                    label="Style by"
                    value={tab}
                    options={modes}
                    onChange={switchTo}
                    className="flex w-full [&>button]:flex-1"
                  />
                )}

            {stored === "code" && (
              <p className="rounded-md bg-amber-500/15 p-2 text-[11px] leading-snug">
                This value is an expression the form can&apos;t show. Edit it as code, or pick a
                form to replace it.
              </p>
            )}

            {(pv.mode === "value" || pv.mode === "default") && (
              <div className="space-y-1.5">
                <ValueInput
                  spec={spec}
                  label={label}
                  value={pv.mode === "value" ? pv.value : spec.default}
                  onChange={(v) => set({ mode: "value", value: v })}
                />
                {pv.mode === "default" && (
                  <p className="text-muted-foreground text-[11px]">
                    Not set: the default
                    {spec.default !== undefined ? ` (${formatValue(spec.default, spec)})` : ""}{" "}
                    applies.
                  </p>
                )}
              </div>
            )}

            {pv.mode === "zoom" && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold">Rate of change</p>
                  <RateSelect
                    rate={pv.rate}
                    smooth={smooth}
                    onChange={(rate) => set({ ...pv, rate })}
                  />
                </div>
                <StopsTable
                  spec={spec}
                  stops={pv.stops}
                  inputLabel="Zoom"
                  inputMin={0}
                  inputMax={24}
                  firstIsBase={pv.rate.kind === "step"}
                  onChange={(stops) => set({ ...pv, stops })}
                />
              </div>
            )}

            {(pv.mode === "match" || pv.mode === "range") && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold">Data field</p>
                  <FieldPicker
                    value={pv.field}
                    fields={fields}
                    onChange={(field) => set({ ...pv, field })}
                  />
                </div>
                {smooth && (
                  <Segmented
                    label="Data kind"
                    value={pv.mode}
                    options={[
                      { id: "match", label: "Categories" },
                      { id: "range", label: "Number range" },
                    ]}
                    onChange={(m) =>
                      m === "range"
                        ? set({
                            mode: "range",
                            field: pv.field,
                            stops: startingStops(sample, [0, 100]),
                          })
                        : set({
                            mode: "match",
                            field: pv.field,
                            cases: [["value 1", sample]],
                            fallback: sample,
                          })
                    }
                    className="flex w-full [&>button]:flex-1"
                  />
                )}
                {pv.mode === "range" ? (
                  <StopsTable
                    spec={spec}
                    stops={pv.stops}
                    inputLabel={pv.field}
                    onChange={(stops) => set({ ...pv, stops })}
                  />
                ) : (
                  <MatchCases spec={spec} pv={pv} seen={fields.get(pv.field)} onChange={set} />
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t px-3 py-2">
        <span className="text-muted-foreground text-[11px]">
          {pv.mode === "default" ? "Using the default" : "Set on this layer"}
        </span>
        <button
          type="button"
          disabled={pv.mode === "default"}
          onClick={() => onChange(undefined)}
          className="rounded-md px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-500/10 disabled:opacity-40"
        >
          Clear value
        </button>
      </div>
    </aside>
  );
}

/** Categories → values, plus the value for everything else. */
function MatchCases({
  spec,
  pv,
  seen,
  onChange,
}: {
  spec: PropSpec;
  pv: Extract<PropValue, { mode: "match" }>;
  seen?: Set<string | number>;
  onChange: (pv: PropValue) => void;
}) {
  const used = new Set(pv.cases.map(([k]) => k));
  const unused = [...(seen ?? [])].filter((v) => !used.has(v));
  const setCase = (i: number, next: [string | number, unknown]) =>
    onChange({ ...pv, cases: pv.cases.map((c, j) => (j === i ? next : c)) });
  return (
    <div className="space-y-1.5">
      <div className="text-muted-foreground grid grid-cols-[6rem_1fr_1.75rem] gap-1.5 text-[11px] font-semibold">
        <span>When {pv.field} is</span>
        <span>{propertyLabel(spec.name)}</span>
      </div>
      {pv.cases.map(([k, v], i) => (
        <div key={i} className="grid grid-cols-[6rem_1fr_1.75rem] items-center gap-1.5">
          <TextField
            label={`Category ${i + 1}`}
            value={String(k)}
            mono
            onChange={(t) =>
              setCase(i, [
                typeof k === "number" && t.trim() !== "" && !Number.isNaN(Number(t))
                  ? Number(t)
                  : t,
                v,
              ])
            }
          />
          <ValueInput
            spec={spec}
            value={v}
            compact
            label={`Value for ${String(k)}`}
            onChange={(x) => setCase(i, [k, x])}
          />
          <button
            type="button"
            aria-label={`Remove ${String(k)}`}
            onClick={() => onChange({ ...pv, cases: pv.cases.filter((_, j) => j !== i) })}
            className="text-muted-foreground hover:text-foreground grid size-7 place-items-center rounded"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() =>
            onChange({
              ...pv,
              cases: [...pv.cases, [unused[0] ?? `value ${pv.cases.length + 1}`, pv.fallback]],
            })
          }
          className="text-primary flex items-center gap-1 text-xs font-semibold hover:underline"
        >
          <Plus className="size-3.5" /> Add category
        </button>
        {unused.slice(0, 8).map((v) => (
          <button
            key={String(v)}
            type="button"
            title={`Add ${String(v)}`}
            onClick={() => onChange({ ...pv, cases: [...pv.cases, [v, pv.fallback]] })}
            className="hover:bg-foreground/5 rounded border px-1.5 py-0.5 font-mono text-[11px]"
          >
            + {String(v)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[6rem_1fr_1.75rem] items-center gap-1.5 border-t pt-2">
        <span className="text-[11px] font-semibold">Everything else</span>
        <ValueInput
          spec={spec}
          value={pv.fallback}
          compact
          label="Value for everything else"
          onChange={(x) => onChange({ ...pv, fallback: x })}
        />
      </div>
    </div>
  );
}
