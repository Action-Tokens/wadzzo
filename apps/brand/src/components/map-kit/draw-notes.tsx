"use client";

import type mapboxgl from "mapbox-gl";
import { useEffect, useState } from "react";
import { Popup, useMap } from "react-map-gl/mapbox";

import { drawPopupInfo, isDrawStyleLayer } from "@wadzzo/map-style";

type Note = { lng: number; lat: number; title?: string; note: string };

/** Layers drawn above the map that a click should go to instead of a drawing's note. */
const OWN_LAYERS = ["hotspot-fill"];

/** The note of the drawing at a point on a custom map, if it has one. */
export function drawNoteAt(
  map: Pick<mapboxgl.Map, "getStyle" | "queryRenderedFeatures">,
  point: mapboxgl.PointLike,
): { title?: string; note: string } | null {
  const layers = (map.getStyle()?.layers ?? []).map((l) => l.id).filter(isDrawStyleLayer);
  if (!layers.length) return null;
  for (const f of map.queryRenderedFeatures(point, { layers })) {
    const info = drawPopupInfo(f.properties);
    if (info) return info;
  }
  return null;
}

/**
 * A custom map's drawings with a note (docs/map-editor §7.1): clicking one shows its label and
 * note in a popup. Drawings without a note do nothing.
 */
export function DrawNotes() {
  const { current } = useMap();
  const [open, setOpen] = useState<Note | null>(null);

  useEffect(() => {
    const map = current?.getMap();
    if (!map) return;
    const onClick = (e: mapboxgl.MapMouseEvent) => {
      const own = OWN_LAYERS.filter((id) => map.getLayer(id));
      if (own.length && map.queryRenderedFeatures(e.point, { layers: own }).length) return;
      const hit = drawNoteAt(map, e.point);
      setOpen(hit ? { lng: e.lngLat.lng, lat: e.lngLat.lat, ...hit } : null);
    };
    // Whether this set the pointer cursor (so it only clears its own).
    let pointing = false;
    const onMove = (e: mapboxgl.MapMouseEvent) => {
      const over = drawNoteAt(map, e.point) !== null;
      if (over === pointing) return;
      pointing = over;
      map.getCanvas().style.cursor = over ? "pointer" : "";
    };
    map.on("click", onClick);
    map.on("mousemove", onMove);
    return () => {
      map.off("click", onClick);
      map.off("mousemove", onMove);
    };
  }, [current]);

  if (!open) return null;
  return (
    <Popup
      longitude={open.lng}
      latitude={open.lat}
      onClose={() => setOpen(null)}
      closeOnClick={false}
      maxWidth="260px"
    >
      <div className="space-y-1 pr-3 text-sm text-neutral-900">
        {open.title && <p className="font-semibold">{open.title}</p>}
        <p className="whitespace-pre-line">{open.note}</p>
      </div>
    </Popup>
  );
}
