"use client";

import { Flag, X } from "lucide-react";
import { useMemo } from "react";
import { Marker } from "react-map-gl/mapbox";

import { cutPuzzle } from "@wadzzo/geo/puzzle";
import { platformBranding } from "@wadzzo/platform/branding";
import { PuzzlePieceMark } from "@wadzzo/ui/patterns/puzzle-piece";

import { useMapFormCard } from "~/features/pins/map-form-card";
import { useHuntBrand } from "~/features/hunts/hunt-brand";
import { api } from "~/utils/api";

import { piecePicture, type huntsOnMap } from "./hunts-on-map";
import { HuntLines } from "./maker-map";

/**
 * Every saved hunt on the brand map (`huntsOnMap`): its dashed line from the start flag, and each
 * spot as its puzzle piece. Tapping one opens that hunt in the hunt maker.
 */
export function HuntsOnMapLayer({
  shown,
  tappable,
}: {
  shown: ReturnType<typeof huntsOnMap>;
  /** Off while a hunt is being made: taps there place its spots. */
  tappable: boolean;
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
  const style = tappable ? undefined : { pointerEvents: "none" as const };

  return (
    <>
      <HuntLines id="hunts-all-lines" sections={shown.sections} />
      {shown.starts.map((s) => (
        <Marker key={`start-${s.huntId}`} latitude={s.lat} longitude={s.lng} style={style}>
          <button
            type="button"
            aria-label={`${s.title}: start`}
            title={s.title}
            onClick={(e) => {
              e.stopPropagation();
              open(s.huntId);
            }}
            className="grid size-7 place-items-center rounded-full border-2 border-white bg-[#1d64c8] text-white shadow-md"
          >
            <Flag className="size-3.5" />
          </button>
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
              image={piecePicture(s.cover, me.data?.profileUrl, platformBranding.assets.logo)}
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
