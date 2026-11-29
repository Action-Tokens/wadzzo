"use client";

import { useState } from "react";

import type { PropSpec } from "@wadzzo/map-style";
import { Switch } from "@wadzzo/ui/components/switch";
import { cn } from "@wadzzo/ui/lib/cn";

import { ColorControl, EnumControl } from "../ui/controls";

const FIELD =
  "bg-surface-2 h-8 w-full min-w-0 rounded-md border border-transparent px-2 text-xs focus:border-primary focus:outline-none";

/** A number field that commits on blur / Enter, clamped to the spec's range. */
export function NumberField({
  value,
  onChange,
  label,
  min,
  max,
  step = "any",
  className,
}: {
  value: number | undefined;
  onChange: (v: number) => void;
  label: string;
  min?: number;
  max?: number;
  step?: number | "any";
  className?: string;
}) {
  const shown = value === undefined ? "" : String(value);
  const [text, setText] = useState(shown);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    setText(shown);
  }
  const commit = () => {
    const n = Number(text);
    if (text.trim() === "" || !Number.isFinite(n)) {
      setText(value === undefined ? "" : String(value));
      return;
    }
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    if (clamped !== value) onChange(clamped);
    setText(String(clamped));
  };
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      type="number"
      min={min}
      max={max}
      step={step}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className={cn(FIELD, "font-mono tabular-nums", className)}
    />
  );
}

/** A text field that commits on blur / Enter. */
export function TextField({
  value,
  onChange,
  label,
  placeholder,
  className,
  mono,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  mono?: boolean;
}) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  return (
    <input
      aria-label={label}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onChange(text)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={cn(FIELD, mono && "font-mono", className)}
    />
  );
}

/** A sensible value of this property's type, for a fresh stop or category. */
export function blankValue(spec: PropSpec): unknown {
  if (spec.default !== undefined) return spec.default;
  switch (spec.type) {
    case "color":
      return "#000000";
    case "number":
      return spec.min ?? 0;
    case "boolean":
      return false;
    case "enum":
      return spec.values?.[0] ?? "";
    case "array":
      return spec.item === "number" ? Array.from({ length: spec.length ?? 2 }, () => 0) : [];
    default:
      return "";
  }
}

/** "#ff0000", "12 px", "round", "[0, 2]": a short read-out of a single value. */
export function formatValue(v: unknown, spec?: PropSpec): string {
  if (v === undefined) return "";
  if (typeof v === "number")
    return `${Math.round(v * 1000) / 1000}${spec?.units === "pixels" ? " px" : ""}`;
  if (typeof v === "string") return v === "" ? "(empty)" : v;
  if (typeof v === "boolean") return v ? "On" : "Off";
  return JSON.stringify(v);
}

/** The control for one value of a property, by its type in the style spec. */
export function ValueInput({
  spec,
  value,
  onChange,
  label,
  compact = false,
}: {
  spec: PropSpec;
  value: unknown;
  onChange: (v: unknown) => void;
  label: string;
  /** In a table row: no slider, smaller controls. */
  compact?: boolean;
}) {
  switch (spec.type) {
    case "color": {
      const color = typeof value === "string" ? value : null;
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          <ColorControl label={label} value={color} onChange={onChange} />
          {!compact && (
            <TextField label={`${label} text`} value={color ?? ""} onChange={onChange} mono />
          )}
        </div>
      );
    }
    case "number": {
      const n = typeof value === "number" ? value : undefined;
      const sliderMax = spec.max ?? (spec.name.includes("opacity") ? 1 : undefined);
      return (
        <div className="flex min-w-0 items-center gap-2">
          {!compact && sliderMax !== undefined && (
            <input
              type="range"
              aria-label={`${label} slider`}
              min={spec.min ?? 0}
              max={sliderMax}
              step={sliderMax <= 1 ? 0.01 : sliderMax <= 10 ? 0.1 : 1}
              value={n ?? spec.min ?? 0}
              onChange={(e) => onChange(Number(e.target.value))}
              className="accent-primary min-w-0 flex-1"
            />
          )}
          <NumberField
            label={label}
            value={n}
            min={spec.min}
            max={spec.max}
            onChange={onChange}
            className={!compact && sliderMax !== undefined ? "w-20 shrink-0" : undefined}
          />
        </div>
      );
    }
    case "enum":
      return (
        <EnumControl
          label={label}
          value={typeof value === "string" ? value : (spec.values?.[0] ?? "")}
          values={spec.values ?? []}
          onChange={onChange}
        />
      );
    case "boolean":
      return <Switch checked={value === true} onCheckedChange={onChange} aria-label={label} />;
    case "array": {
      if (spec.item === "number") {
        const list = Array.isArray(value) ? (value as unknown[]) : [];
        const length = spec.length ?? Math.max(list.length, 2);
        return (
          <div className="flex min-w-0 gap-1">
            {Array.from({ length }, (_, i) => (
              <NumberField
                key={i}
                label={`${label} ${i + 1}`}
                value={typeof list[i] === "number" ? list[i] : undefined}
                onChange={(n) => {
                  const next = Array.from({ length }, (_, j) =>
                    typeof list[j] === "number" ? list[j] : 0,
                  );
                  next[i] = n;
                  onChange(next);
                }}
              />
            ))}
          </div>
        );
      }
      // Lists of words (text-font, anchors…): comma separated.
      const list = Array.isArray(value) ? (value as unknown[]).map(String) : [];
      return (
        <TextField
          label={label}
          value={list.join(", ")}
          placeholder="first, second"
          onChange={(t) =>
            onChange(
              t
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean),
            )
          }
        />
      );
    }
    default: {
      // string, formatted, resolvedImage. "{name}" shows a data field, as in Studio.
      const text = typeof value === "string" ? value : "";
      return (
        <TextField
          label={label}
          value={text}
          placeholder={spec.name === "text-field" ? "{name}" : undefined}
          onChange={onChange}
        />
      );
    }
  }
}
