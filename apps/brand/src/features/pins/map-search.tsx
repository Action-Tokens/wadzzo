"use client";

import { History, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@wadzzo/ui/lib/cn";

import { PlaceSearch, type Place } from "~/components/map-kit/place-search";

/**
 * The brand map's search (Pins › Map): a small 🔍 button that opens into the place search, with
 * the "Expired" switch beside it, folded or open. It shows open when the map first loads, so
 * brands see it, and folds by itself after a few seconds (not while it is being used). Esc or a
 * click outside folds it back; the searched place stays on the map.
 */
/** How long the search shows open when the map first loads. */
const FIRST_LOAD_OPEN_MS = 4500;

export function MapSearch({
  className,
  initialQuery,
  onSelect,
  onClear,
  showExpired,
  onShowExpired,
}: {
  className?: string;
  initialQuery?: string;
  onSelect: (place: Place) => void;
  onClear: () => void;
  showExpired: boolean;
  onShowExpired: (show: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  // Opened by the brand (focus the box), not shown open on first load (leave focus alone).
  const [byHand, setByHand] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // First load: fold after a few seconds, unless the pointer or the cursor is in it.
  useEffect(() => {
    const t = window.setTimeout(() => {
      const el = box.current;
      if (el && !el.matches(":hover") && !el.contains(document.activeElement)) setOpen(false);
    }, FIRST_LOAD_OPEN_MS);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      // The suggestions sit inside the box; a menu opened from it would be in a portal.
      if (
        !box.current?.contains(target) &&
        !target.closest?.("[data-radix-popper-content-wrapper]")
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // On in both states: the folded bar is the 🔍 button and this switch.
  const expired = (edge: string) => (
    <button
      type="button"
      aria-pressed={showExpired}
      aria-label="Show expired pins"
      title={showExpired ? "Expired pins are showing" : "Show expired pins"}
      onClick={() => onShowExpired(!showExpired)}
      className={cn(
        "flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium whitespace-nowrap transition-colors",
        edge,
        showExpired
          ? "border-primary bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground hover:bg-accent",
      )}
    >
      <History className="size-3.5" /> Expired
    </button>
  );

  // One box that grows from the folded bar into the search (and shrinks back), so it opens
  // smoothly instead of jumping.
  return (
    <div
      ref={box}
      className={cn(
        "relative h-10 shrink-0 transition-[width] duration-300 ease-out motion-reduce:transition-none",
        open ? "w-full sm:w-[22rem]" : "w-[9rem]",
        className,
      )}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <RunningEdge />
      {open ? (
        <PlaceSearch
          autoFocus={byHand}
          className="animate-in fade-in duration-300"
          // A soft green edge while typing, not a heavy outline.
          boxClassName="rounded-[8px] focus-within:border-primary/60 focus-within:ring-primary/15 transition-[border-color,box-shadow] focus-within:ring-[3px]"
          initialQuery={initialQuery}
          placeholder="Search a place…"
          onSelect={(p) => {
            onSelect(p);
            setOpen(false);
          }}
          onClear={onClear}
          trailing={expired("-mr-1.5")}
        />
      ) : (
        <div className="bg-card flex size-full items-center gap-1.5 rounded-[8px] border pr-1.5 shadow-sm">
          <button
            type="button"
            aria-label="Search the map"
            title="Search a place or paste coordinates"
            onClick={() => {
              setByHand(true);
              setOpen(true);
            }}
            className="text-foreground hover:bg-accent flex h-full w-10 shrink-0 items-center justify-center rounded-l-[8px] transition-colors"
          >
            <Search className="size-4" />
          </button>
          <span aria-hidden className="bg-border h-5 w-px shrink-0" />
          {expired("")}
        </div>
      )}
    </div>
  );
}

/** One lap of the edge light, in seconds: the same even speed all the way round. */
const EDGE_LAP_S = 6;

/**
 * The light's layers, back to front: a wide faint glow, then a tail that grows brighter to its front. Lengths
 * are parts of the edge (the whole edge is 100), so the light keeps its share of a folded box.
 */
const EDGE_LIGHT = [
  { len: 18, width: 7, color: "var(--color-primary)", opacity: 0.18 },
  { len: 24, width: 2, color: "var(--color-primary)", opacity: 0.25 },
  { len: 14, width: 2, color: "var(--color-primary)", opacity: 0.6 },
  { len: 6, width: 2, color: "var(--color-primary)", opacity: 1 },
] as const;

/**
 * A light in the brand colour that keeps running along the box's edge at an even speed, over a
 * still, soft green glow. It is a dash moving along the rounded outline (not a turning gradient,
 * which races round the short ends of a long box). Off for people who ask for less motion.
 */
function RunningEdge() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 rounded-[8px] shadow-[0_0_14px_-3px_var(--color-primary)] motion-reduce:hidden"
    >
      <svg className="absolute inset-0 size-full overflow-visible">
        {EDGE_LIGHT.map((l) => (
          // Every layer's head is at the same point: a dash of `len` ends where the light is.
          <rect
            key={`${l.len}-${l.width}`}
            width="100%"
            height="100%"
            // The box's corners (rounded-[8px]): the light follows its edge exactly.
            rx={8}
            pathLength={100}
            fill="none"
            stroke={l.color}
            strokeOpacity={l.opacity}
            strokeWidth={l.width}
            strokeLinecap="round"
            strokeDasharray={`${l.len} ${100 - l.len}`}
          >
            <animate
              attributeName="stroke-dashoffset"
              from={l.len}
              to={l.len - 100}
              dur={`${EDGE_LAP_S}s`}
              repeatCount="indefinite"
            />
          </rect>
        ))}
      </svg>
    </span>
  );
}
