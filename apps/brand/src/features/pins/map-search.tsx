"use client";

import { History, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@wadzzo/ui/lib/cn";

import { PlaceSearch, type Place } from "~/components/map-kit/place-search";

/**
 * The brand map's search (Pins › Map): a small 🔍 button that opens into the place search, with
 * the "Expired" switch beside it, folded or open. Esc or a click outside folds it back; the
 * searched place stays on the map.
 */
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
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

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
        "h-10 shrink-0 transition-[width] duration-300 ease-out motion-reduce:transition-none",
        open ? "w-full sm:w-[22rem]" : "w-[9rem]",
        className,
      )}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      {open ? (
        <PlaceSearch
          autoFocus
          className="animate-in fade-in duration-300"
          // A soft green edge while typing, not a heavy outline.
          boxClassName="focus-within:border-primary/60 focus-within:ring-primary/15 transition-[border-color,box-shadow] focus-within:ring-[3px]"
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
        <div className="bg-card flex size-full items-center gap-1.5 rounded-lg border pr-1.5 shadow-sm">
          <button
            type="button"
            aria-label="Search the map"
            title="Search a place or paste coordinates"
            onClick={() => setOpen(true)}
            className="text-foreground hover:bg-accent flex h-full w-10 shrink-0 items-center justify-center rounded-l-lg transition-colors"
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
