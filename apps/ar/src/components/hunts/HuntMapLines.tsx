"use client";

import { Check, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Layer, Marker, Source, useMap } from "react-map-gl/mapbox";

import { huntLabelSize, huntLabels, uprightAngle } from "@wadzzo/geo/hunt-paper";
import { cutPuzzle } from "@wadzzo/geo/puzzle";
import { cn } from "@wadzzo/ui/lib/cn";
import { PuzzlePieceMark } from "@wadzzo/ui/patterns/puzzle-piece";

import type { RouterOutputs } from "~/utils/api";

export type HuntOnMap = RouterOutputs["hunts"]["inArea"][number];

const BROWN = "#7a3d12";

/**
 * Every live hunt on the fan map (docs/hunts), for everyone: the dashed way, each spot as its
 * puzzle piece (cut from the cover, or the brand's picture) with its number, and the hunt's name
 * along every line between two spots, sized to fit and never upside down (as on the brand map),
 * which opens it. The spots' own pins aren't drawn under them.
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
  const view = useMapView();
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
            "line-width": 7,
            "line-opacity": 0.85,
            "line-emissive-strength": 1,
          }}
        />
        <Layer
          id="hunt-lines"
          type="line"
          paint={{
            "line-color": BROWN,
            "line-width": 3.4,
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
      {hunts.flatMap((h) =>
        huntLabels(h.path, h.spots).map((label, i) => {
          const { at } = label;
          const size = huntLabelSize(label.metres, at.lat, view.zoom, h.title);
          return (
            <Marker key={`${h.id}-${i}`} latitude={at.lat} longitude={at.lng} style={{ zIndex: 10 }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(h.id);
                }}
                aria-label={`Open the hunt ${h.title}`}
                style={{ ...size, transform: `rotate(${uprightAngle(label.angle, view.bearing)}deg)` }}
                className="font-hud block truncate rounded-full border-2 border-[#7a3d12] bg-[#f3dfb0] px-2 py-px leading-tight font-bold text-[#5a2a08] shadow-lg"
              >
                {h.title}
              </button>
            </Marker>
          );
        }),
      )}
    </>
  );
}

/** The map's zoom and bearing, kept up to date when a move ends (labels follow then, not every frame). */
function useMapView() {
  const { current: map } = useMap();
  const [view, setView] = useState(() => ({ zoom: map?.getZoom() ?? 16, bearing: map?.getBearing() ?? 0 }));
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
