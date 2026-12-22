"use client";

import { Flag } from "lucide-react";
import { useMemo } from "react";
import { Layer, Marker, Source } from "react-map-gl/mapbox";

import type { RouterOutputs } from "~/utils/api";

export type HuntOnMap = RouterOutputs["hunts"]["inArea"][number];

const BROWN = "#7a3d12";

/**
 * Every live hunt on the fan map (docs/hunts), for everyone: the dashed way, each spot's number
 * where its pin stands, and a flag with the hunt's name at the start that opens it.
 */
export function HuntMapLines({
  hunts,
  onOpen,
}: {
  hunts: HuntOnMap[];
  onOpen: (id: string) => void;
}) {
  const [lines, spots] = useMemo(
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
      {
        type: "FeatureCollection" as const,
        features: hunts.flatMap((h) =>
          h.spots.map((s) => ({
            type: "Feature" as const,
            properties: { n: String(s.position), end: s.position === h.spots.length },
            geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] },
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
      <Source id="hunt-spots" type="geojson" data={spots}>
        <Layer
          id="hunt-spots"
          type="circle"
          paint={{
            "circle-radius": 11,
            "circle-color": ["case", ["get", "end"], "#b3261e", "#fff4d6"],
            "circle-stroke-color": ["case", ["get", "end"], "#ffffff", BROWN],
            "circle-stroke-width": 2,
            "circle-emissive-strength": 1,
          }}
        />
        <Layer
          id="hunt-spot-numbers"
          type="symbol"
          layout={{
            "text-field": ["get", "n"],
            "text-size": 12,
            "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
            "text-allow-overlap": true,
          }}
          paint={{
            "text-color": ["case", ["get", "end"], "#ffffff", BROWN],
            "text-emissive-strength": 1,
          }}
        />
      </Source>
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
