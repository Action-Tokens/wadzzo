"use client";

import mapboxgl from "mapbox-gl";
import { useEffect, useRef } from "react";

import { mapStylePath } from "@wadzzo/map-style";

import { env } from "~/env";

import type { EditorMap } from "./editor";
import { logMapErrors } from "./map-canvas";
import { useEditor } from "./state/editor-store";

/**
 * Preview (docs/map-editor §8.2): the published map beside the draft, cameras kept in step.
 * The right half of the canvas shows what viewers see now.
 */
export function CompareView({ map, draftMap }: { map: EditorMap; draftMap: mapboxgl.Map }) {
  const container = useRef<HTMLDivElement>(null);
  const theme = useEditor((s) => s.theme);
  const published = useRef<mapboxgl.Map | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const m = new mapboxgl.Map({
      container: container.current,
      accessToken: env.NEXT_PUBLIC_MAPBOX_API,
      style: window.location.origin + mapStylePath(map.id, theme, map.publishedVersion),
      center: draftMap.getCenter(),
      zoom: draftMap.getZoom(),
      pitch: draftMap.getPitch(),
      bearing: draftMap.getBearing(),
      maxPitch: 85,
      interactive: true,
    });
    published.current = m;
    logMapErrors(m);
    // Keep both cameras together; `syncing` stops the two from echoing each other.
    let syncing = false;
    const follow = (from: mapboxgl.Map, to: mapboxgl.Map) => () => {
      if (syncing) return;
      syncing = true;
      to.jumpTo({
        center: from.getCenter(),
        zoom: from.getZoom(),
        pitch: from.getPitch(),
        bearing: from.getBearing(),
      });
      syncing = false;
    };
    const a = follow(draftMap, m);
    const b = follow(m, draftMap);
    draftMap.on("move", a);
    m.on("move", b);
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(container.current);
    return () => {
      draftMap.off("move", a);
      ro.disconnect();
      m.remove();
      published.current = null;
    };
  }, [draftMap, map.id, map.publishedVersion, theme]);

  // Full size under the draft, shown only right of the divider: both halves frame the same view.
  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      <div
        className="pointer-events-auto absolute inset-0"
        style={{ clipPath: "inset(0 0 0 50%)" }}
      >
        <div ref={container} className="h-full w-full" />
      </div>
      <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(0,0,0,0.4)]" />
      <span className="absolute top-3 right-[calc(50%+0.75rem)] rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white">
        Draft
      </span>
      <span className="absolute top-3 left-[calc(50%+0.75rem)] rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white">
        Published v{map.publishedVersion}
      </span>
    </div>
  );
}
