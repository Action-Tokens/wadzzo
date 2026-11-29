"use client";

import type mapboxgl from "mapbox-gl";
import { useEffect, useState } from "react";
import { Popup, useMap } from "react-map-gl/mapbox";

import { drawPopupInfo, isDrawStyleLayer } from "@wadzzo/map-style";

type Note = { lng: number; lat: number; title?: string; note: string };

/** The note of the custom map drawing at a point, if it has one. */
function drawNoteAt(map: mapboxgl.Map, point: mapboxgl.PointLike) {
  const layers = (map.getStyle()?.layers ?? []).map((l) => l.id).filter(isDrawStyleLayer);
  if (!layers.length) return null;
  for (const f of map.queryRenderedFeatures(point, { layers })) {
    const info = drawPopupInfo(f.properties);
    if (info) return info;
  }
  return null;
}

/**
 * A custom map's drawings with a note (docs/map-editor §7.2): tapping one shows its label and
 * note. Drawings without a note do nothing.
 */
export function DrawNotes() {
  const { current } = useMap();
  const [open, setOpen] = useState<Note | null>(null);

  useEffect(() => {
    const map = current?.getMap();
    if (!map) return;
    const onClick = (e: mapboxgl.MapMouseEvent) => {
      const hit = drawNoteAt(map, e.point);
      setOpen(hit ? { lng: e.lngLat.lng, lat: e.lngLat.lat, ...hit } : null);
    };
    map.on("click", onClick);
    return () => void map.off("click", onClick);
  }, [current]);

  if (!open) return null;
  return (
    <Popup
      longitude={open.lng}
      latitude={open.lat}
      onClose={() => setOpen(null)}
      closeOnClick={false}
      maxWidth="240px"
    >
      <div className="space-y-1 pr-3 text-[13px] text-neutral-900">
        {open.title && <p className="font-semibold">{open.title}</p>}
        <p className="whitespace-pre-line">{open.note}</p>
      </div>
    </Popup>
  );
}
