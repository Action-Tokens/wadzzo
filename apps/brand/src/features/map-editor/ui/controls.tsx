"use client";

import { RotateCcw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { HexColorInput, HexColorPicker } from "react-colorful";

import { formatColor, parseColor } from "@wadzzo/map-style";
import { Switch } from "@wadzzo/ui/components/switch";
import { cn } from "@wadzzo/ui/lib/cn";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/poster/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";

/** One labelled control row in a Simple mode section; `changed` shows a Reset button. */
export function ControlRow({
  label,
  children,
  changed,
  onReset,
  stacked = false,
  disabled = false,
  hint,
}: {
  label: string;
  children: ReactNode;
  changed?: boolean;
  onReset?: () => void;
  /** Label above the control (sliders, wide selects) instead of beside it. */
  stacked?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const reset = changed && onReset && (
    <button
      type="button"
      onClick={onReset}
      title="Back to the template's value"
      aria-label={`Reset ${label}`}
      className="text-muted-foreground hover:text-foreground shrink-0 rounded p-0.5"
    >
      <RotateCcw className="size-3" />
    </button>
  );
  return (
    <div
      className={cn(
        "text-sm",
        stacked ? "space-y-1.5" : "flex items-center gap-2",
        disabled && "opacity-50",
      )}
    >
      <div className={cn("min-w-0", !stacked && "flex-1")}>
        <div className="flex min-w-0 items-center gap-1">
          <span className={cn("truncate", changed && "font-semibold")}>{label}</span>
          {changed && (
            <span className="bg-primary size-1.5 shrink-0 rounded-full" aria-label="changed" />
          )}
          {stacked && <span className="flex-1" />}
          {reset}
        </div>
        {hint && <p className="text-muted-foreground text-[11px] leading-snug">{hint}</p>}
      </div>
      <div className={cn(!stacked && "shrink-0")}>{children}</div>
    </div>
  );
}

/**
 * A swatch that opens a picker. `onChange(color, live)` fires while dragging (live = true) and
 * once more at the end; callers coalesce the drag into one undo step.
 */
export function ColorControl({
  value,
  onChange,
  label,
  disabled,
  varies = false,
}: {
  value: string | null;
  onChange: (color: string) => void;
  label: string;
  disabled?: boolean;
  /** The value is a sample: the real one changes with zoom or differs between layers. */
  varies?: boolean;
}) {
  const parsed = parseColor(value);
  const alpha = parsed?.alpha ?? 1;
  const [hex, setHex] = useState(parsed?.hex ?? "#888888");
  useEffect(() => {
    if (parsed) setHex(parsed.hex);
  }, [parsed?.hex]); // eslint-disable-line react-hooks/exhaustive-deps -- follow outside changes only
  const set = (h: string) => {
    setHex(h);
    onChange(formatColor(h, alpha));
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${label}: ${value ?? "varies"}`}
          className="border-foreground/20 relative h-7 w-10 overflow-hidden rounded-md border-2 bg-[repeating-conic-gradient(#ccc_0_25%,#fff_0_50%)] bg-[length:8px_8px]"
        >
          <span className="absolute inset-0" style={{ background: value ?? undefined }} />
          {(!parsed || varies) && (
            <span className="absolute right-0 bottom-0 rounded-tl bg-black/60 px-0.5 text-[9px] leading-none font-bold text-white">
              …
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 space-y-2 p-3" align="end">
        <HexColorPicker color={hex} onChange={set} style={{ width: "100%" }} />
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground text-xs">#</span>
          <HexColorInput
            color={hex}
            onChange={set}
            aria-label={`${label} hex`}
            className="bg-surface-2 w-full rounded-md px-2 py-1 font-mono text-xs uppercase"
          />
        </div>
        {(varies || !parsed) && (
          <p className="text-muted-foreground text-[11px]">
            This uses several colours. Picking one sets them all.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function SwitchControl({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />;
}

export function SliderControl({
  value,
  onChange,
  min,
  max,
  step,
  label,
  format = (v) => String(v),
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  label: string;
  format?: (v: number) => string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="accent-primary min-w-0 flex-1"
      />
      <span className="text-muted-foreground w-10 text-right font-mono text-xs tabular-nums">
        {format(value)}
      </span>
    </div>
  );
}

export function EnumControl({
  value,
  values,
  onChange,
  label,
  names = {},
}: {
  value: string;
  values: readonly string[];
  onChange: (v: string) => void;
  label: string;
  names?: Record<string, string>;
}) {
  const name = (v: string) => names[v] ?? v.charAt(0).toUpperCase() + v.slice(1);
  if (values.length <= 4 && values.every((v) => name(v).length <= 10))
    return (
      <Segmented
        label={label}
        value={value}
        options={values.map((v) => ({ id: v, label: name(v) }))}
        onChange={onChange}
        className="flex w-full [&>button]:flex-1"
      />
    );
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-8 w-full text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {values.map((v) => (
          <SelectItem key={v} value={v}>
            {name(v)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A text field that commits on blur / Enter (not on every key). */
export function TextControl({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onChange(text)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className="bg-surface-2 h-8 w-full rounded-md px-2 text-xs"
    />
  );
}
