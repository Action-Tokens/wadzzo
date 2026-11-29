"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useMap } from "react-map-gl/mapbox";

/**
 * Renders its children (sources and layers) only while the map's style is fully loaded, imports
 * included. A custom map (docs/map-editor) imports Mapbox Standard; adding a source before that
 * import is in throws "Style is not done loading". `style.load` fires after the imports.
 */
export function StyleGate({ children }: { children: ReactNode }) {
  const { current } = useMap();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const map = current?.getMap();
    if (!map) return;
    const on = () => setLoaded(true);
    const off = () => setLoaded(false);
    if (map.isStyleLoaded()) on();
    map.on("style.load", on);
    map.on("styledataloading", off);
    return () => {
      map.off("style.load", on);
      map.off("styledataloading", off);
    };
  }, [current]);
  return loaded ? <>{children}</> : null;
}
