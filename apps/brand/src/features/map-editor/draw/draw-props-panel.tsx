"use client";

import { Copy, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  resolveDrawStyle,
  type DrawFeature,
  type DrawLayer,
  type DrawStyle,
  type Theme,
} from "@wadzzo/map-style";
import { Switch } from "@wadzzo/ui/components/switch";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import { Button } from "@wadzzo/ui/poster/button";

import { useEditor } from "../state/editor-store";
import { ColorControl, ControlRow, SliderControl } from "../ui/controls";
import { PanelSection } from "../ui/panel";
import { measure } from "./geometry";
import type { DrawingApi } from "./use-drawing";

type StyleKey = keyof DrawStyle;

const DASHES = { solid: [] as number[], dashed: [3, 2], dotted: [0.5, 2] };
type Dash = keyof typeof DASHES;
const dashName = (d: number[] | undefined): Dash =>
  !d?.length ? "solid" : d[0]! < 1 ? "dotted" : "dashed";

/** What a layer (or one feature) draws, so its style form shows only the relevant parts. */
function kinds(features: DrawFeature[]) {
  const t = new Set(
    features.map((f) =>
      f.properties.kind === "text" ? "Text" : f.geometry.type.replace("Multi", ""),
    ),
  );
  const empty = features.length === 0;
  return {
    area: empty || t.has("Polygon"),
    line: empty || t.has("Polygon") || t.has("LineString"),
    point: empty || t.has("Point"),
    text: true,
  };
}

/** Colour, width, size… for one theme. `value` is the resolved look; `own` what's actually set. */
function StyleForm({
  value,
  own,
  show,
  onChange,
  onReset,
}: {
  value: Required<DrawStyle>;
  own: DrawStyle;
  show: ReturnType<typeof kinds>;
  onChange: (key: StyleKey, v: DrawStyle[StyleKey]) => void;
  onReset: (key: StyleKey) => void;
}) {
  const row = (key: StyleKey) => ({ changed: own[key] !== undefined, onReset: () => onReset(key) });
  const color = (key: StyleKey, label: string) => (
    <ControlRow label={label} {...row(key)}>
      <ColorControl label={label} value={value[key] as string} onChange={(c) => onChange(key, c)} />
    </ControlRow>
  );
  const slider = (
    key: StyleKey,
    label: string,
    min: number,
    max: number,
    step: number,
    fmt?: (v: number) => string,
  ) => (
    <ControlRow label={label} stacked {...row(key)}>
      <SliderControl
        label={label}
        value={value[key] as number}
        min={min}
        max={max}
        step={step}
        format={fmt}
        onChange={(v) => onChange(key, v)}
      />
    </ControlRow>
  );
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="space-y-3">
      {show.area && (
        <>
          {color("fillColor", "Fill")}
          {slider("fillOpacity", "Fill opacity", 0, 1, 0.05, pct)}
        </>
      )}
      {show.line && (
        <>
          {color("lineColor", show.area ? "Outline" : "Line")}
          {slider("lineWidth", show.area ? "Outline width" : "Line width", 0, 20, 0.5)}
          {slider("lineOpacity", "Line opacity", 0, 1, 0.05, pct)}
          <ControlRow label="Line style" stacked {...row("lineDash")}>
            <Segmented
              label="Line style"
              value={dashName(value.lineDash)}
              options={[
                { id: "solid", label: "Solid" },
                { id: "dashed", label: "Dashed" },
                { id: "dotted", label: "Dotted" },
              ]}
              onChange={(d) => onChange("lineDash", DASHES[d])}
              className="flex w-full [&>button]:flex-1"
            />
          </ControlRow>
        </>
      )}
      {show.point && (
        <>
          {color("pointColor", "Point")}
          {slider("pointRadius", "Point size", 2, 24, 1)}
          {color("pointStrokeColor", "Point outline")}
        </>
      )}
      {color("textColor", "Label colour")}
      {slider("textSize", "Label size", 8, 40, 1)}
      {color("textHaloColor", "Label outline")}
      {slider("textHaloWidth", "Label outline width", 0, 5, 0.5)}
    </div>
  );
}

function useLayerEdit(layerId: string) {
  const apply = useEditor((s) => s.apply);
  return (recipe: (l: DrawLayer) => void, key?: string) =>
    apply(
      (d) => {
        const l = d.drawings.find((x) => x.id === layerId);
        if (l) recipe(l);
      },
      key ? { coalesceKey: `draw:${layerId}:${key}` } : undefined,
    );
}

function Header({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-1 border-b px-4 py-3">
      <h3 className="flex-1 text-xs font-bold tracking-wide uppercase">{title}</h3>
      {children}
      <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

/** Right panel for a draw layer: name, visibility, zoom range, its look per theme. */
export function DrawLayerPanel({ layer }: { layer: DrawLayer }) {
  const theme = useEditor((s) => s.theme);
  const select = useEditor((s) => s.select);
  const edit = useLayerEdit(layer.id);
  const darkSame = layer.style.dark === undefined;
  const own: DrawStyle =
    theme === "dark" && !darkSame ? (layer.style.dark ?? {}) : layer.style.light;
  const target = (l: DrawLayer): DrawStyle =>
    theme === "dark" && l.style.dark !== undefined ? l.style.dark : l.style.light;
  const zoomRange: [number, number] = [layer.minzoom ?? 0, layer.maxzoom ?? 24];

  return (
    <div className="divide-y">
      <Header title="Drawing layer" onClose={() => select({ kind: null })} />
      <PanelSection title="Layer">
        <div className="space-y-3">
          <label className="block space-y-1 text-sm">
            <span>Name</span>
            <input
              key={layer.id}
              defaultValue={layer.name}
              maxLength={80}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== layer.name) edit((l) => void (l.name = name));
              }}
              className="bg-surface-2 h-8 w-full rounded-md px-2 text-sm"
            />
          </label>
          <ControlRow label="Visible">
            <Switch
              checked={layer.visible}
              onCheckedChange={(v) => edit((l) => void (l.visible = v))}
              aria-label="Visible"
            />
          </ControlRow>
          <ControlRow label="Locked" hint="Locked layers can't be changed on the map.">
            <Switch
              checked={layer.locked}
              onCheckedChange={(v) => edit((l) => void (l.locked = v))}
              aria-label="Locked"
            />
          </ControlRow>
          <ControlRow
            label={`Shown from zoom ${zoomRange[0]} to ${zoomRange[1]}`}
            stacked
            changed={layer.minzoom !== undefined || layer.maxzoom !== undefined}
            onReset={() =>
              edit((l) => {
                delete l.minzoom;
                delete l.maxzoom;
              })
            }
          >
            <div className="space-y-1">
              <SliderControl
                label="Minimum zoom"
                value={zoomRange[0]}
                min={0}
                max={24}
                step={1}
                onChange={(v) =>
                  edit(
                    (l) =>
                      void (v === 0
                        ? delete l.minzoom
                        : (l.minzoom = Math.min(v, (l.maxzoom ?? 24) - 1))),
                    "minzoom",
                  )
                }
              />
              <SliderControl
                label="Maximum zoom"
                value={zoomRange[1]}
                min={0}
                max={24}
                step={1}
                onChange={(v) =>
                  edit(
                    (l) =>
                      void (v === 24
                        ? delete l.maxzoom
                        : (l.maxzoom = Math.max(v, (l.minzoom ?? 0) + 1))),
                    "maxzoom",
                  )
                }
              />
            </div>
          </ControlRow>
        </div>
      </PanelSection>
      <PanelSection title={`Look · ${theme}`}>
        {theme === "dark" && (
          <ControlRow label="Same as light">
            <Switch
              checked={darkSame}
              aria-label="Same as light"
              onCheckedChange={(same) =>
                edit((l) => {
                  if (same) delete l.style.dark;
                  else l.style.dark = { ...l.style.light };
                })
              }
            />
          </ControlRow>
        )}
        <div
          className={theme === "dark" && darkSame ? "pointer-events-none opacity-50" : undefined}
        >
          <StyleForm
            value={resolveDrawStyle(layer.style, theme)}
            own={own}
            show={kinds(layer.features)}
            onChange={(key, v) =>
              edit((l) => void (target(l)[key] = v as never), `style:${theme}:${key}`)
            }
            onReset={(key) => edit((l) => void delete target(l)[key], `style:${theme}:${key}`)}
          />
        </div>
      </PanelSection>
    </div>
  );
}

/** Right panel for one drawn feature: label, note, measurements, its own look (Advanced). */
export function FeaturePanel({
  layer,
  feature,
  api,
}: {
  layer: DrawLayer;
  feature: DrawFeature;
  api: DrawingApi;
}) {
  const theme = useEditor((s) => s.theme);
  const select = useEditor((s) => s.select);
  const edit = useLayerEdit(layer.id);
  const fid = feature.properties.id;
  const editFeature = (recipe: (f: DrawFeature) => void, key?: string) =>
    edit(
      (l) => {
        const f = l.features.find((x) => x.properties.id === fid);
        if (f) recipe(f);
      },
      key ? `f:${fid}:${key}` : undefined,
    );
  const isText = feature.properties.kind === "text";
  const labelRef = useRef<HTMLInputElement>(null);
  // A new text drawing: straight into its label.
  useEffect(() => {
    if (isText && !feature.properties.label) labelRef.current?.focus();
  }, [fid]); // eslint-disable-line react-hooks/exhaustive-deps -- only when another feature is picked

  const own = feature.properties.style?.[theme] ?? {};
  const [ownLook, setOwnLook] = useState(Object.keys(own).length > 0);
  const measurements = measure(feature.geometry);

  return (
    <div className="divide-y">
      <Header
        title={isText ? "Text" : "Drawing"}
        onClose={() => select({ kind: "drawLayer", id: layer.id })}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Duplicate"
          onClick={api.duplicateSelection}
        >
          <Copy />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Delete" onClick={api.deleteSelection}>
          <Trash2 />
        </Button>
      </Header>
      <PanelSection title={`In ${layer.name}`}>
        <div className="space-y-3">
          <TextField
            key={`${fid}:label`}
            inputRef={labelRef}
            label={isText ? "Text" : "Label"}
            value={feature.properties.label ?? ""}
            maxLength={200}
            placeholder={isText ? "What it says on the map" : "Shown on the map"}
            onCommit={(v) =>
              editFeature((f) => void (v ? (f.properties.label = v) : delete f.properties.label))
            }
          />
          <TextField
            key={`${fid}:note`}
            label="Note"
            multiline
            value={feature.properties.note ?? ""}
            maxLength={2000}
            placeholder="Shown when someone taps it"
            onCommit={(v) =>
              editFeature((f) => void (v ? (f.properties.note = v) : delete f.properties.note))
            }
          />
          {measurements.length > 0 && (
            <dl className="bg-surface-2 grid grid-cols-2 gap-2 rounded-lg p-2.5 text-xs">
              {measurements.map((m) => (
                <div key={m.label}>
                  <dt className="text-muted-foreground">{m.label}</dt>
                  <dd className="font-mono font-semibold">{m.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </PanelSection>
      <PanelSection title={`Own look · ${theme}`}>
        <ControlRow label="Different from the layer">
          <Switch
            checked={ownLook}
            aria-label="Different from the layer"
            onCheckedChange={(on) => {
              setOwnLook(on);
              if (!on)
                editFeature((f) => {
                  if (f.properties.style) delete f.properties.style[theme];
                  if (f.properties.style && !Object.keys(f.properties.style).length)
                    delete f.properties.style;
                });
            }}
          />
        </ControlRow>
        {ownLook && (
          <StyleForm
            value={resolveDrawStyle(layer.style, theme, feature.properties.style)}
            own={own}
            show={kinds([feature])}
            onChange={(key, v) =>
              editFeature((f) => {
                const s = ((f.properties.style ??= {})[theme] ??= {});
                (s as Record<string, unknown>)[key] = v;
              }, `style:${theme}:${key}`)
            }
            onReset={(key) =>
              editFeature((f) => {
                const s = f.properties.style?.[theme];
                if (s) delete s[key];
              })
            }
          />
        )}
      </PanelSection>
    </div>
  );
}

/** Commits on blur / Enter (one undo step per edit, not per key). */
function TextField({
  label,
  value,
  onCommit,
  multiline,
  maxLength,
  placeholder,
  inputRef,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  maxLength: number;
  placeholder?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const v = text.trim();
    if (v !== value) onCommit(v);
  };
  const cls = "bg-surface-2 w-full rounded-md px-2 py-1.5 text-sm";
  return (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      {multiline ? (
        <textarea
          value={text}
          rows={3}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          className={cls}
        />
      ) : (
        <input
          ref={inputRef}
          value={text}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={cls}
        />
      )}
    </label>
  );
}
