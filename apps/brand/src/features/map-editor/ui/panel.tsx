"use client";

import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@wadzzo/ui/lib/cn";

/** A titled block in an editor panel; `collapsible` ones fold. */
export function PanelSection({
  title,
  children,
  actions,
  collapsible = false,
  defaultOpen = true,
  className,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={cn("space-y-3 p-4", className)}>
      <div className="flex items-center gap-2">
        {collapsible ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex flex-1 items-center gap-1 text-left text-xs font-bold tracking-wide uppercase"
          >
            <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} />
            {title}
          </button>
        ) : (
          <h3 className="flex-1 text-xs font-bold tracking-wide uppercase">{title}</h3>
        )}
        {actions}
      </div>
      {(!collapsible || open) && children}
    </section>
  );
}

/** A label + control row. */
export function FieldRow({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {hint && <span className="text-muted-foreground block text-[11px]">{hint}</span>}
      </span>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Shown in a panel that has nothing to list. */
export function PanelEmpty({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground p-4 text-sm">{children}</p>;
}
