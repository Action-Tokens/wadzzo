"use client";

import { cn } from "../lib/cn";

/**
 * A small either-or choice shown as joined buttons (a radio group underneath,
 * so it reads and tabs like one). For two to four short options.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = "md",
  className,
}: {
  value: T;
  options: readonly {
    id: T;
    label: string;
    /** Can't be chosen right now; `title` says why. */
    disabled?: boolean;
    title?: string;
  }[];
  onChange: (id: T) => void;
  /** Names the group for screen readers. */
  label?: string;
  /** "sm" for tight spots such as a panel header. */
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "bg-surface-2 inline-flex rounded-lg p-0.5",
        size === "sm" ? "gap-0.5 rounded-md" : "gap-1",
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.id)}
          className={cn(
            "font-medium disabled:cursor-not-allowed disabled:opacity-45",
            size === "sm" ? "h-6 rounded-[5px] px-2 text-[11px]" : "h-8 rounded-md px-3 text-xs",
            value === o.id ? "bg-card shadow-sm" : "text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
