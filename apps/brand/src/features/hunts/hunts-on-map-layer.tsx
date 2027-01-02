"use client";

import { X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Marker, useMap } from "react-map-gl/mapbox";

import { huntLabelSize, uprightAngle } from "@wadzzo/geo/hunt-paper";

import { cutPuzzle } from "@wadzzo/geo/puzzle";
import { platformBranding } from "@wadzzo/platform/branding";
import { PuzzlePieceMark } from "@wadzzo/ui/patterns/puzzle-piece";

import { useMapFormCard } from "~/features/pins/map-form-card";
import { useHuntBrand } from "~/features/hunts/hunt-brand";
import { api } from "~/utils/api";

import { piecePicture, type huntsOnMap } from "./hunts-on-map";
import { HuntLines } from "./maker-map";

/**
 * Every saved hunt on the brand map (`huntsOnMap`): its dashed line, its name in the middle of the
 * line between spot 1 and spot 2, and each spot as its puzzle piece. Tapping one opens that hunt in the hunt maker.
 */
export function HuntsOnMapLayer({
  shown,
  tappable,
  brands,
}: {
  shown: ReturnType<typeof huntsOnMap>;
  /** Off while a hunt is being made: taps there place its spots. */
  tappable: boolean;
  /** The brands on the map when it shows several: each hunt gets its own brand's picture. */
  brands?: { id: string; profileUrl: string | null }[];
}) {
  // The acting brand's picture when an admin works for a brand, else the signed-in brand's.
  const brand = useHuntBrand();
  const mine = api.fan.creator.meCreator.useQuery(undefined, {
    staleTime: 5 * 60_000,
    enabled: !brand,
  });
  const me = brand ? { data: { profileUrl: brand.profileUrl } } : mine;
  const puzzles = useMemo(() => {
    const cut = new Map<number, ReturnType<typeof cutPuzzle>>();
    for (const s of shown.spots) if (!cut.has(s.count)) cut.set(s.count, cutPuzzle(s.count));
    return cut;
  }, [shown.spots]);
  const open = (id: string) => useMapFormCard.getState().open({ kind: "hunt", id });
  const { zoom, bearing } = useMapView();
  const style = tappable ? undefined : { pointerEvents: "none" as const };

  return (
    <>
      <HuntLines id="hunts-all-lines" sections={shown.sections} />
      {shown.labels.map((s, i) => (
        <Marker key={`label-${s.huntId}-${i}`} latitude={s.lat} longitude={s.lng} style={style}>
          <HuntTitle
            title={s.title}
            {...huntLabelSize(s.metres, s.lat, zoom, s.title)}
            rotate={uprightAngle(s.angle, bearing)}
            onClick={(e) => {
              e.stopPropagation();
              open(s.huntId);
            }}
          />
        </Marker>
      ))}
      {shown.spots.map((s) => (
        <Marker key={`${s.huntId}-${s.index}`} latitude={s.lat} longitude={s.lng} style={style}>
          <button
            type="button"
            aria-label={`${s.title}: ${s.end ? `spot ${s.index + 1}, the end` : `spot ${s.index + 1}`}`}
            title={s.title}
            onClick={(e) => {
              e.stopPropagation();
              open(s.huntId);
            }}
          >
            <PuzzlePieceMark
              piece={puzzles.get(s.count)!.pieces[s.index] ?? puzzles.get(s.count)!.pieces[0]!}
              image={piecePicture(
                s.cover,
                brands ? brands.find((b) => b.id === s.creatorId)?.profileUrl : me.data?.profileUrl,
                platformBranding.assets.logo,
              )}
              size={44}
              badge={s.end ? <X className="size-3" strokeWidth={3.5} /> : s.index + 1}
              badgeClassName={s.end ? "bg-[#b3261e]" : undefined}
            />
          </button>
        </Marker>
      ))}
    </>
  );
}

/**
 * A hunt's name on the map, on a line of its trail and turned along it (the same on the fan maps):
 * a brown-edged paper label that opens the hunt.
 */
export function HuntTitle({
  title,
  fontSize,
  maxWidth,
  rotate,
  onClick,
}: {
  title: string;
  /** From `huntLabelSize`: small enough to fit its line at this zoom. */
  fontSize: number;
  maxWidth: number;
  /** Degrees clockwise, along its line and never upside down (`uprightAngle`). */
  rotate: number;
  onClick?: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Open the hunt ${title}`}
      title={title}
      onClick={onClick}
      style={{ fontSize, maxWidth, transform: `rotate(${rotate}deg)` }}
      className="font-hud block truncate rounded-full border-2 border-[#7a3d12] bg-[#f3dfb0] px-2 py-px leading-tight font-bold text-[#5a2a08] shadow-md"
    >
      {title}
    </button>
  );
}

/** The map's zoom and bearing, kept up to date when a move ends (labels follow then, not every frame). */
function useMapView() {
  const { current: map } = useMap();
  const [view, setView] = useState(() => ({
    zoom: map?.getZoom() ?? 16,
    bearing: map?.getBearing() ?? 0,
  }));
  useEffect(() => {
    if (!map) return;
    const update = () => setView({ zoom: map.getZoom(), bearing: map.getBearing() });
    map.on("moveend", update);
    return () => {
      map.off("moveend", update);
    };
  }, [map]);
  return view;
}
