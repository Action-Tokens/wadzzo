"use client";

import { CalendarDays, Flag, MapPin, Sparkles, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Layer, Marker, Source, useMap } from "react-map-gl/mapbox";
import { create } from "zustand";

import { toMapboxArea, type AreaFeature } from "@wadzzo/geo/map-geometry";
import { cutPuzzle } from "@wadzzo/geo/puzzle";
import { platformBranding } from "@wadzzo/platform/branding";
import { cn } from "@wadzzo/ui/lib/cn";
import { PuzzlePieceMark } from "@wadzzo/ui/patterns/puzzle-piece";

import { piecePicture } from "~/features/hunts/hunts-on-map";
import { api } from "~/utils/api";

import { pickTrail, shownTrail, useMapPick } from "./map-pick";

export type AgentMarker = {
  id: string;
  lat: number;
  lng: number;
  title: string;
  kind: "place" | "event" | "pin";
  /** Shown faded (e.g. a place the brand already pinned). */
  muted?: boolean;
  /** A hunt's start: drawn as its flag. */
  start?: boolean;
  /** A hunt's spot: drawn as its puzzle piece (`count` pieces; the last is the end). */
  piece?: { index: number; count: number; end: boolean };
};

/**
 * What the map agent puts on the map: the results of the card the person is
 * looking at, the item they clicked, and the brand's home area outline.
 */
export const useAgentMap = create<{
  markers: AgentMarker[];
  /** Which card the markers came from (re-showing the same card doesn't refit). */
  sourceId: string | null;
  focus: { id: string; lat: number; lng: number; at: number } | null;
  homeArea: AreaFeature | null;
  /** Join the markers in order with a trail line (a hunt card's start and spots). */
  trail: boolean;
  /**
   * The hunt card shown: its cover, cut into its pieces on the map (null: none yet), and whether
   * it is still a preview (not created: pieces faded, "Not created yet" at the start).
   */
  hunt: { cover: string | null; preview: boolean };
  setHunt: (hunt: { cover: string | null; preview: boolean }) => void;
  show: (sourceId: string, markers: AgentMarker[], trail?: boolean) => void;
  clear: () => void;
  focusOn: (m: { id: string; lat: number; lng: number }) => void;
  setHomeArea: (f: AreaFeature | null) => void;
}>()((set) => ({
  markers: [],
  sourceId: null,
  focus: null,
  homeArea: null,
  trail: false,
  hunt: { cover: null, preview: true },
  setHunt: (hunt) => set({ hunt }),
  show: (sourceId, markers, trail = false) => set({ sourceId, markers, trail }),
  clear: () =>
    set({
      sourceId: null,
      markers: [],
      focus: null,
      trail: false,
      hunt: { cover: null, preview: true },
    }),
  focusOn: (m) => set({ focus: { ...m, at: Date.now() } }),
  setHomeArea: (homeArea) => set({ homeArea }),
}));

const KIND = {
  place: { icon: MapPin, ring: "border-info", fill: "bg-info" },
  event: { icon: CalendarDays, ring: "border-warning", fill: "bg-warning" },
  pin: { icon: Sparkles, ring: "border-primary", fill: "bg-primary" },
} as const;

/** Render inside a BaseMap: the home area outline and the agent's result markers. */
export function AgentMapLayer() {
  const { current: map } = useMap();
  const { markers, sourceId, focus, homeArea, trail: shown, hunt } = useAgentMap();
  // A hunt's pieces show its cover, else the brand's picture, else the platform logo.
  const me = api.fan.creator.meCreator.useQuery(undefined, { staleTime: 5 * 60_000 });
  const picture = piecePicture(hunt.cover, me.data?.profileUrl, platformBranding.assets.logo);
  const pieceCount = markers.find((m) => m.piece)?.piece?.count ?? 0;
  const puzzle = useMemo(() => (pieceCount ? cutPuzzle(pieceCount) : null), [pieceCount]);
  const picks = useMapPick((s) => s.points);
  const pickActive = useMapPick((s) => s.active);
  const trail = useMemo(() => {
    // Taps for a hunt while picking; then the hunt card's stops.
    const line =
      pickTrail({ active: pickActive, points: picks }) ?? shownTrail({ trail: shown, markers });
    return (
      line && {
        type: "Feature" as const,
        properties: {},
        geometry: { type: "LineString" as const, coordinates: line },
      }
    );
  }, [pickActive, picks, shown, markers]);

  const area = useMemo(() => {
    const f = toMapboxArea(homeArea);
    return f ? { type: "FeatureCollection" as const, features: [f] } : null;
  }, [homeArea]);

  // Frame new results.
  useEffect(() => {
    if (!map || markers.length === 0) return;
    const lngs = markers.map((m) => m.lng);
    const lats = markers.map((m) => m.lat);
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      // Leave room for the chat window on wide screens.
      {
        padding: {
          top: 90,
          bottom: 60,
          left: 60,
          right: window.innerWidth >= 1024 ? 480 : 60,
        },
        maxZoom: 15,
        duration: 900,
      },
    );
    // Only when a different card's results arrive, not on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sourceId]);

  useEffect(() => {
    if (map && focus)
      map.flyTo({
        center: [focus.lng, focus.lat],
        zoom: Math.max(map.getZoom(), 16),
        duration: 700,
      });
  }, [map, focus]);

  return (
    <>
      {area && (
        <Source id="agent-home-area" type="geojson" data={area}>
          <Layer
            id="agent-home-area-fill"
            type="fill"
            paint={{ "fill-color": "#6366f1", "fill-opacity": 0.04 }}
          />
          <Layer
            id="agent-home-area-line"
            type="line"
            paint={{
              "line-color": "#6366f1",
              "line-width": 1.5,
              "line-opacity": 0.6,
              "line-dasharray": [2, 2],
            }}
          />
        </Source>
      )}
      {trail && (
        // A hunt's taps joined in order, like the hunt maker's trail.
        <Source id="agent-pick-trail" type="geojson" data={trail}>
          <Layer
            id="agent-pick-trail-edge"
            type="line"
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{ "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.85 }}
          />
          <Layer
            id="agent-pick-trail"
            type="line"
            paint={{ "line-color": "#7a3d12", "line-width": 3.4, "line-dasharray": [2.4, 2] }}
          />
        </Source>
      )}
      {picks.map((p, i) => (
        <Marker
          key={`pick-${i}`}
          latitude={p.lat}
          longitude={p.lng}
          anchor="bottom"
          style={{ zIndex: 3 }}
        >
          <span className="flex flex-col items-center">
            <span className="bg-primary text-primary-foreground border-background flex size-8 items-center justify-center rounded-full border-2 text-sm font-bold shadow-lg">
              {i + 1}
            </span>
            <span className="bg-primary -mt-0.5 size-2 rotate-45 rounded-[1px]" aria-hidden />
          </span>
        </Marker>
      ))}
      {markers.map((m) => {
        const k = KIND[m.kind];
        const focused = focus?.id === m.id;
        if (m.start || (m.piece && puzzle))
          return (
            <Marker
              key={`${m.kind}-${m.id}`}
              latitude={m.lat}
              longitude={m.lng}
              // The flag sits under the pieces: zoomed out, it is right beside spot 1.
              style={{ zIndex: focused ? 2 : m.start ? 0 : 1 }}
            >
              <span
                title={m.title}
                className={cn("block transition-transform", focused && "scale-125")}
              >
                {m.piece && puzzle ? (
                  <PuzzlePieceMark
                    piece={puzzle.pieces[m.piece.index] ?? puzzle.pieces[0]!}
                    image={picture}
                    size={48}
                    dimmed={hunt.preview}
                    badge={
                      m.piece.end ? <X className="size-3" strokeWidth={3.5} /> : m.piece.index + 1
                    }
                    badgeClassName={m.piece.end ? "bg-[#b3261e]" : undefined}
                  />
                ) : (
                  <span className="relative block">
                    <span className="grid size-8 place-items-center rounded-full border-2 border-white bg-[#1d64c8] text-white shadow-md">
                      <Flag className="size-4" />
                    </span>
                    {hunt.preview && (
                      // Nothing is made until Create on the card: say so where the hunt starts.
                      <span className="bg-card text-foreground absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shadow-md">
                        Preview · not created yet
                      </span>
                    )}
                  </span>
                )}
              </span>
            </Marker>
          );
        return (
          <Marker
            key={`${m.kind}-${m.id}`}
            latitude={m.lat}
            longitude={m.lng}
            anchor="bottom"
            style={{ zIndex: focused ? 2 : 1 }}
          >
            <span
              title={m.title}
              className={cn(
                "flex flex-col items-center transition-transform",
                m.muted && "opacity-50",
                focused && "scale-125",
              )}
            >
              <span
                className={cn(
                  "bg-card flex size-7 items-center justify-center rounded-full border-2 shadow-md",
                  k.ring,
                )}
              >
                <k.icon className="text-foreground size-3.5" />
              </span>
              <span className={cn("-mt-0.5 size-2 rotate-45 rounded-[1px]", k.fill)} aria-hidden />
            </span>
          </Marker>
        );
      })}
    </>
  );
}
