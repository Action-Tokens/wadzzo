"use client";

import { AlertTriangle, Coins, Loader2 } from "lucide-react";
import { useRef, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../poster/popover";
import { cn } from "../lib/cn";

/** What one AI answer cost, as `aiSettings.callCost` returns it. */
export type AiCallCost = {
  calls: number;
  failedCalls: number;
  usd: number;
  credits: number;
  inputTokens: number;
  outputTokens: number;
  images: number;
  models: string[];
  keySource: string;
  free: boolean;
  unpriced: boolean;
};

// Costs are whole micro-dollars, so two significant digits never need an exponent ($0.000047).
export const usd = (n: number) =>
  n === 0 ? "$0" : n < 0.01 ? `$${Number(n.toPrecision(2))}` : `$${n.toFixed(n < 1 ? 3 : 2)}`;
export const credits = (n: number) =>
  n === 0 ? "0" : n < 0.01 ? "<0.01" : n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString();

/** "0.17 credits · $0.00017 · gpt-4o-mini", for a toast after an AI answer. */
export const costSummary = (c: AiCallCost) =>
  [`${credits(c.credits)} credits`, usd(c.usd), c.models[0]].filter(Boolean).join(" · ");

/**
 * A tiny coin + number under an AI answer (what it cost, in credits). Tap or click it, or hover
 * with a mouse, for the details: dollars, model, tokens, images, who pays. Takes almost no room,
 * and works the same on a phone (tap) and a desktop (hover or click).
 */
export function AiCostChip({
  cost,
  loading,
  className,
}: {
  cost: AiCallCost | undefined;
  loading?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoverOpen = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(closing.current);
    setOpen(true);
  };
  const hoverClose = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    closing.current = setTimeout(() => setOpen(false), 150);
  };

  if (!cost)
    return loading ? (
      <span
        className={cn("text-muted-foreground inline-flex h-5 w-fit items-center px-1", className)}
        aria-label="Working out the cost"
      >
        <Loader2 className="size-3 animate-spin" />
      </span>
    ) : null;
  if (cost.calls === 0) return null;
  const c = cost;
  const tokens = c.inputTokens + c.outputTokens;
  const who =
    c.keySource === "brand"
      ? "Your own key (billed by the provider)"
      : c.keySource === "mixed"
        ? "Partly your key, partly the platform's"
        : c.free
          ? "Free daily allowance"
          : "The platform's key";
  const rows = [
    ["Model", c.models.join(", ")],
    tokens > 0
      ? ["Tokens", `${c.inputTokens.toLocaleString()} in · ${c.outputTokens.toLocaleString()} out`]
      : null,
    c.images > 0 ? ["Images", String(c.images)] : null,
    c.calls > 1 ? ["AI calls", String(c.calls)] : null,
    c.failedCalls > 0 ? ["Failed", String(c.failedCalls)] : null,
    ["Paid by", who],
  ].filter((row): row is [string, string] => row !== null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="ai-cost-note"
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          aria-label={`Cost: ${credits(c.credits)} credits (${usd(c.usd)}). Show details`}
          className={cn(
            "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px] leading-none whitespace-nowrap tabular-nums transition-colors outline-none focus-visible:ring-2",
            open && "bg-muted text-foreground",
            className,
          )}
        >
          <Coins className="size-3 text-amber-500" />
          {credits(c.credits)}
          <span className="sr-only"> credits</span>
          {c.unpriced && <AlertTriangle className="size-3 text-amber-600" />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className="w-64 p-3 text-xs"
        onPointerEnter={hoverOpen}
        onPointerLeave={hoverClose}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
          Cost of this answer
        </p>
        <p className="mt-1 flex items-baseline gap-2 tabular-nums">
          <span className="text-foreground text-lg font-semibold">{credits(c.credits)}</span>
          <span className="text-muted-foreground">credits · {usd(c.usd)}</span>
        </p>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-2">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-foreground min-w-0 break-words tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground mt-2 text-[11px]">1 credit = $0.001</p>
        {c.unpriced && (
          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
            A model here has no price listed yet, so the real cost is higher.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
