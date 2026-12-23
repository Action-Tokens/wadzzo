"use client";

import { Check, Flag, X } from "lucide-react";
import { useMemo } from "react";
import { Layer, Marker, Source } from "react-map-gl/mapbox";

import { cutPuzzle } from "@wadzzo/geo/puzzle";
import { cn } from "@wadzzo/ui/lib/cn";
import { PuzzlePieceMark } from "@wadzzo/ui/patterns/puzzle-piece";

import type { RouterOutputs } from "~/utils/api";

export type HuntOnMap = RouterOutputs["hunts"]["inArea"][number];

const BROWN = "#7a3d12";

/**
 * Every live hunt on the fan map (docs/hunts), for everyone: the dashed way, each spot as its
 * puzzle piece (cut from the cover, or the brand's picture) with its number, and a flag with the
 * hunt's name at the start that opens it. The spots' own pins aren't drawn under them.
 */
export function HuntMapLines({
  hunts,
  onOpen,
  selectedId,
  onSelectSpot,
  found,
  waiting,
}: {
  hunts: HuntOnMap[];
  onOpen: (id: string) => void;
  /** The pin open in the sheet. */
  selectedId: string | null;
  onSelectSpot: (pinId: string) => void;
  /** Spots this fan found (their pin ids): a tick instead of the number. */
  found: Set<string>;
  /** Spots not open to this fan yet: faded. */
  waiting: Set<string>;
}) {
  const puzzles = useMemo(
    () => new Map(hunts.map((h) => [h.id, cutPuzzle(Math.max(h.spots.length, 1))])),
    [hunts],
  );
  const [lines] = useMemo(
    () => [
      {
        type: "FeatureCollection" as const,
        features: hunts.flatMap((h) =>
          h.path.map((coordinates) => ({
            type: "Feature" as const,
            properties: {},
            geometry: { type: "LineString" as const, coordinates },
          })),
        ),
      },
    ],
    [hunts],
  );

  return (
    <>
      <Source id="hunt-lines" type="geojson" data={lines}>
        <Layer
          id="hunt-lines-edge"
          type="line"
          layout={{ "line-join": "round", "line-cap": "round" }}
          paint={{
            "line-color": "#ffffff",
            "line-width": 6,
            "line-opacity": 0.8,
            "line-emissive-strength": 1,
          }}
        />
        <Layer
          id="hunt-lines"
          type="line"
          paint={{
            "line-color": BROWN,
            "line-width": 3,
            "line-dasharray": [2.4, 2],
            "line-emissive-strength": 1,
          }}
        />
      </Source>
      {hunts.flatMap((h) =>
        h.spots.map((s) => {
          const piece = puzzles.get(h.id)?.pieces[s.position - 1];
          if (!piece || !s.pinId) return null;
          const pinId = s.pinId;
          const end = s.position === h.spots.length;
          const done = found.has(pinId);
          return (
            <Marker
              key={pinId}
              latitude={s.lat}
              longitude={s.lng}
              style={{ zIndex: selectedId === pinId ? 9 : 5 }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectSpot(pinId);
                }}
                aria-label={`${h.title}, spot ${s.position}${done ? ", found" : ""}`}
                className={cn("block rounded-lg", selectedId === pinId && "ring-4 ring-[#ff9d1f]")}
              >
                <PuzzlePieceMark
                  piece={piece}
                  image={h.picture}
                  size={52}
                  dimmed={!done && waiting.has(pinId)}
                  badge={
                    done ? (
                      <Check size={11} strokeWidth={3.5} />
                    ) : end ? (
                      <X size={11} strokeWidth={3.5} />
                    ) : (
                      s.position
                    )
                  }
                  badgeClassName={done ? "bg-[#1f9d55]" : end ? "bg-[#b3261e]" : "bg-[#7a3d12]"}
                />
              </button>
            </Marker>
          );
        }),
      )}
      {hunts.map((h) => {
        const at = h.start ?? h.spots[0];
        return (
          at && (
            <Marker
              key={h.id}
              latitude={at.lat}
              longitude={at.lng}
              anchor="left"
              offset={[-14, 0]}
              style={{ zIndex: 10 }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(h.id);
                }}
                aria-label={`Open the hunt ${h.title}`}
                className="font-hud flex max-w-[170px] items-center gap-1.5 rounded-full border-2 border-white bg-[#1d64c8] py-0.5 pr-2.5 pl-1 text-[11px] font-bold text-white shadow-lg"
              >
                <Flag size={14} strokeWidth={2.6} className="shrink-0" />
                <span className="truncate">{h.title}</span>
              </button>
            </Marker>
          )
        );
      })}
    </>
  );
}
