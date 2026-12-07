"use client";

import { useEffect } from "react";
import { useMap } from "react-map-gl/mapbox";

import { AppError, ErrorCodes } from "@wadzzo/errors";
import { syncDrawings, type Drawings, type StyleSpecification } from "@wadzzo/map-style";

import { loadOverlayDrawings, type DesignRef } from "./layer-designs";

const fetchStyle = async (path: string): Promise<StyleSpecification> => {
  const res = await fetch(window.location.origin + path);
  if (!res.ok)
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: `No style (${res.status})` });
  return (await res.json()) as StyleSpecification;
};

/**
 * The drawings of the other designed layers that are on (docs/layers, layer designs), added on
 * top of the map's look. Kept in step when they change, when the theme changes, and after the
 * style is swapped (which drops everything added at runtime).
 */
export function OverlayDrawings({
  overlays,
  theme,
}: {
  overlays: readonly DesignRef[];
  theme: "light" | "dark";
}) {
  const { current } = useMap();
  const key = overlays.map((o) => `${o.id}@${o.version}`).join(",");
  useEffect(() => {
    const map = current?.getMap();
    if (!map) return;
    let cancelled = false;
    let wanted: Drawings[] = [];
    const sync = () => {
      if (cancelled) return;
      // A style that imports Mapbox Standard isn't ready for new layers until it's idle.
      if (map.isStyleLoaded()) syncDrawings(map, wanted);
      else map.once("idle", sync);
    };
    void loadOverlayDrawings(overlays, theme, fetchStyle).then((d) => {
      wanted = d;
      sync();
    });
    const afterSwap = () => map.once("idle", sync);
    map.on("style.load", afterSwap);
    return () => {
      cancelled = true;
      map.off("style.load", afterSwap);
      // Leaving: take this set off (the next run adds what's wanted then).
      if (map.isStyleLoaded()) syncDrawings(map, []);
    };
    // `key` stands for `overlays`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, key, theme]);
  return null;
}
