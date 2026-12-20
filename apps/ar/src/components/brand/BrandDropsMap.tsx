"use client";

import { Map as MapIcon, Maximize2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef } from "react";

import type { DesignRef } from "@wadzzo/map-style";
import type { ArPin, Coords } from "@wadzzo/ar-core/ar/types";

import { EmbedMap, type EmbedMapHandle, type FitPadding } from "~/components/embed/EmbedMap";
import { Skeleton } from "~/components/ui/Skeleton";

/**
 * A brand's drops on a map (docs/layers, brand pages): the brand page's hero and its full-screen
 * map. Only the drops whose layer is on, on the look the layers give (the last designed layer
 * on, else the brand's base look), with the other designed layers' drawings on top. Reframes on
 * the drops shown whenever the switches change them.
 */
export function BrandDropsMap({
  pins,
  look,
  overlays,
  loading,
  full,
  selectedId,
  onSelect,
  padding,
}: {
  pins: ArPin[];
  look: DesignRef | null;
  overlays: readonly DesignRef[];
  loading: boolean;
  /** Full screen: pan and zoom freely. The hero keeps page scrolling (Ctrl/⌘ or two fingers to zoom). */
  full: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Kept clear of the buttons and anything over the map's edges. */
  padding: FitPadding;
}) {
  const ref = useRef<EmbedMapHandle>(null);
  const ready = useRef(false);
  // Where the map opens (their middle; read once), until it has loaded and frames the drops.
  const hasPins = pins.length > 0;
  const initial = useMemo(() => openAt(pins), [hasPins]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = pins.map((p) => p.id).join(",");

  const fit = useCallback(() => ref.current?.fitPins(pins, padding), [pins, padding]);
  useEffect(() => {
    if (ready.current) fit();
    // `key` stands for the drops shown.
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <Skeleton className="absolute inset-0" rounded="rounded-none" />;
  return (
    <EmbedMap
      ref={ref}
      pins={pins}
      customMap={look}
      overlays={overlays}
      initial={initial}
      onReady={() => {
        // Loaded: frame the drops at once; from now on a change of drops reframes it.
        ref.current?.fitPins(pins, padding, false);
        ready.current = true;
      }}
      cooperative={!full}
      selectedId={selectedId}
      onSelect={onSelect}
      onViewport={() => undefined}
      me={null}
    />
  );
}

/** The middle of the drops (on one: close up); the world when there are none. */
function openAt(pins: readonly Coords[]): { center: Coords; zoom: number } {
  if (pins.length === 0) return { center: { lat: 20, lng: 0 }, zoom: 2 };
  const lat = pins.reduce((s, p) => s + p.lat, 0) / pins.length;
  const lng = pins.reduce((s, p) => s + p.lng, 0) / pins.length;
  return { center: { lat, lng }, zoom: pins.length === 1 ? 14 : 10 };
}

/** "No drops shown", over the map (every switch off, or a brand with none live). */
export function NoBrandDrops({ filtered }: { filtered: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <span className="ar-glass text-ar-text flex items-center gap-2 rounded-full px-3.5 py-2 text-[12.5px] font-semibold">
        <MapIcon size={14} strokeWidth={2.2} className="text-ar-green-hot" />
        {filtered ? "Every layer is hidden" : "No drops yet"}
      </span>
    </div>
  );
}

/** The hero's "open full screen" button. */
export function ExpandMapButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Open the map full screen"
      onClick={onClick}
      className="ar-glass text-ar-text flex h-9 w-9 items-center justify-center rounded-full"
    >
      <Maximize2 size={15} strokeWidth={2.2} />
    </button>
  );
}
