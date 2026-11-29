"use client";

import { Compass, Minus, Plus, Search, X } from "lucide-react";
import type mapboxgl from "mapbox-gl";
import { useEffect, useState } from "react";

import { cn } from "@wadzzo/ui/lib/cn";

import { PlaceSearch } from "~/components/map-kit/place-search";

import { ViewMenu } from "./debug/view-tools";

const BUTTON =
  "grid size-8 place-items-center bg-card text-foreground transition hover:bg-muted disabled:opacity-40";

/** Search, zoom and compass, top right of the map (Mapbox Studio layout). */
export function MapControls({ map }: { map: mapboxgl.Map }) {
  const [searching, setSearching] = useState(false);
  const [bearing, setBearing] = useState(map.getBearing());
  const [pitch, setPitch] = useState(map.getPitch());
  useEffect(() => {
    const update = () => {
      setBearing(map.getBearing());
      setPitch(map.getPitch());
    };
    map.on("rotate", update);
    map.on("pitch", update);
    return () => {
      map.off("rotate", update);
      map.off("pitch", update);
    };
  }, [map]);
  const centre = map.getCenter();

  return (
    <div className="absolute top-3 right-3 z-10 flex items-start gap-2">
      {searching && (
        <div className="w-72">
          <PlaceSearch
            proximity={{ lat: centre.lat, lng: centre.lng }}
            onSelect={(p) => {
              map.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14) });
              setSearching(false);
            }}
            className="shadow-lg"
          />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          aria-label={searching ? "Close search" : "Search a place"}
          title="Search a place"
          onClick={() => setSearching((s) => !s)}
          className={cn(BUTTON, "rounded-md border shadow-sm")}
        >
          {searching ? <X className="size-4" /> : <Search className="size-4" />}
        </button>
        <div className="flex flex-col divide-y overflow-hidden rounded-md border shadow-sm">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => map.zoomIn()}
            className={BUTTON}
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => map.zoomOut()}
            className={BUTTON}
          >
            <Minus className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Face north and lie flat"
            title="Face north (and flat)"
            onClick={() => map.resetNorthPitch()}
            className={BUTTON}
          >
            <Compass
              className="size-4 transition-transform"
              style={{ transform: `rotate(${-bearing - 45}deg) rotateX(${pitch}deg)` }}
            />
          </button>
        </div>
        <ViewMenu map={map} className={cn(BUTTON, "rounded-md border shadow-sm")} />
      </div>
    </div>
  );
}
