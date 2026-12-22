"use client";

import { Crosshair, Loader2, MapPin, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { env } from "~/env";
import { cn } from "@wadzzo/ui/lib/cn";

import { parseCoordinates, type LatLng } from "@wadzzo/geo/map-geometry";

export type Place = LatLng & { name: string; address?: string };

type GeocodeFeature = {
  properties: {
    name?: string;
    full_address?: string;
    place_formatted?: string;
    coordinates: { latitude: number; longitude: number };
  };
};

/**
 * Place search on Mapbox geocoding (replaces Google Places). Typing a
 * coordinate pair ("23.81, 90.41") jumps straight to it. Arrow keys + Enter
 * pick a suggestion.
 */
export function PlaceSearch({
  onSelect,
  placeholder = "Search a place or paste coordinates",
  className,
  proximity,
  initialQuery = "",
  onClear,
  autoFocus,
  trailing,
  boxClassName,
}: {
  /** Classes for the box itself (its border and focus look). */
  boxClassName?: string;
  /** Put the cursor in the box when it appears (a search opened from its button). */
  autoFocus?: boolean;
  /** Inside the box, at its end (the map's "Expired" switch). */
  trailing?: ReactNode;
  onSelect: (place: Place) => void;
  /** Text to start with, e.g. the place picked before leaving the page. */
  initialQuery?: string;
  /** Called when the box is cleared with its × button. */
  onClear?: () => void;
  placeholder?: string;
  className?: string;
  /** Bias results near here (e.g. the map centre). */
  proximity?: LatLng;
}) {
  const listId = useId();
  const [q, setQ] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<Place[]>([]);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const coords = parseCoordinates(q);

  useEffect(() => {
    if (coords || q.trim().length < 3) return; // nothing to look up (results are hidden below)
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      const url = new URL("https://api.mapbox.com/search/geocode/v6/forward");
      url.searchParams.set("q", q.trim());
      url.searchParams.set("limit", "6");
      url.searchParams.set("access_token", env.NEXT_PUBLIC_MAPBOX_API);
      url.searchParams.set("proximity", proximity ? `${proximity.lng},${proximity.lat}` : "ip");
      fetch(url, { signal: ctrl.signal })
        .then((r) => r.json() as Promise<{ features?: GeocodeFeature[] }>)
        .then((d) => {
          setResults(
            (d.features ?? []).map((f) => ({
              name: f.properties.name ?? f.properties.full_address ?? "Place",
              address: f.properties.place_formatted ?? f.properties.full_address,
              lat: f.properties.coordinates.latitude,
              lng: f.properties.coordinates.longitude,
            })),
          );
          setActive(0);
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const options: Place[] = coords
    ? [
        {
          ...coords,
          name: `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`,
          address: "Coordinates",
        },
      ]
    : q.trim().length < 3
      ? []
      : results;
  const choose = (p: Place) => {
    onSelect(p);
    setQ(p.name);
    setOpen(false);
  };

  return (
    <div ref={box} className={cn("relative", className)}>
      <div
        className={cn(
          "bg-card focus-within:ring-ring flex h-10 items-center gap-2 rounded-lg border px-3 shadow-sm focus-within:ring-2",
          boxClassName,
        )}
      >
        <Search className="text-muted-foreground size-4 shrink-0" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          autoFocus={autoFocus}
          onKeyDown={(e) => {
            if (!options.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => (a + 1) % options.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a - 1 + options.length) % options.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(options[active]!);
            } else if (e.key === "Escape") setOpen(false);
          }}
          placeholder={placeholder}
          className="placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
        />
        {loading && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
        {q && !loading && (
          <button
            type="button"
            onClick={() => (setQ(""), setResults([]), onClear?.())}
            aria-label="Clear search"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        )}
        {trailing}
      </div>
      {open && options.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="bg-popover absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border shadow-lg"
        >
          {options.map((p, i) => (
            <li key={`${p.lat},${p.lng},${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(p)}
                className={cn(
                  "flex w-full items-start gap-2.5 px-3 py-2 text-left",
                  i === active && "bg-accent",
                )}
              >
                {coords ? (
                  <Crosshair className="text-primary mt-0.5 size-4 shrink-0" />
                ) : (
                  <MapPin className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{p.name}</span>
                  {p.address && (
                    <span className="text-muted-foreground block truncate text-xs">
                      {p.address}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
