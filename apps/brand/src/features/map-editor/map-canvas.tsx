"use client";

import "mapbox-gl/dist/mapbox-gl.css";

import mapboxgl from "mapbox-gl";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { buildStyle, type MapDoc, type Theme } from "@wadzzo/map-style";

import { env } from "~/env";

import { TERRA_PREFIX } from "./draw/terra";
import { useEditor } from "./state/editor-store";
import { units } from "@wadzzo/platform/units";

/**
 * The editor's map: plain mapbox-gl (the drawing tools need the raw map), showing the draft as
 * viewers will see it: `buildStyle(doc, theme)`, re-applied with a style diff on every change.
 */

const MapContext = createContext<mapboxgl.Map | null>(null);
/** The editor's mapbox-gl map, once it's created (null before). */
export const useEditorMap = () => useContext(MapContext);
/** Wrap the whole editor (panels too) so everything can reach the map once it has loaded. */
export const EditorMapProvider = MapContext.Provider;

const DEFAULT_VIEW = {
  center: [90.4125, 23.8103] as [number, number],
  zoom: 13,
  pitch: 45,
  bearing: 0,
};

/** Applies the doc to the map: at most once per frame, and only after the doc or theme changed. */
function useStyleSync(map: mapboxgl.Map | null, skipDrawLayers: readonly string[]) {
  // A preview (changes under review) wins over the doc until it's accepted or dropped.
  const doc = useEditor((s) => s.preview ?? s.doc);
  const theme = useEditor((s) => s.theme);
  const frame = useRef<number | null>(null);
  // What the map shows now. The map was created with the doc and theme it loaded with, so the
  // first sync has nothing to do (re-applying it makes mapbox-gl rebuild the whole style).
  const applied = useRef<{ doc: MapDoc | null; theme: Theme; skip: string } | null>(null);
  const skip = skipDrawLayers.join(",");
  useEffect(() => {
    if (!map || !doc) return;
    if (!applied.current) applied.current = { doc, theme, skip };
    const a = applied.current;
    if (a.doc === doc && a.theme === theme && a.skip === skip) return;
    applied.current = { doc, theme, skip };
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      applyStyle(map, doc, theme, skip ? skip.split(",") : []);
    });
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [map, doc, theme, skip]);
}

/** mapbox-gl turns raised terrain off in browsers that add noise to canvases (Brave and others). */
export const isTerrainBlocked = (map: mapboxgl.Map | null) =>
  (map?.style as { disableElevatedTerrain?: boolean } | undefined)?.disableElevatedTerrain === true;

/** What to say where someone turns 3D terrain on in such a browser. */
export const TERRAIN_BLOCKED_NOTE =
  "This browser blocks raised terrain (its canvas privacy protection), so it stays flat here. Viewers in other browsers see it.";

type Import = NonNullable<ReturnType<typeof buildStyle>["imports"]>[number];
type Config = Record<string, unknown>;

/**
 * Per map: the imports the map's stylesheet was last loaded with, the config each import has live
 * now, and the theme. mapbox-gl 3.32 can't diff `imports` (it rebuilds the whole style), so config
 * changes go through setConfigProperty and the diff keeps seeing the loaded imports.
 */
const loaded = new WeakMap<
  mapboxgl.Map,
  { imports: Import[]; live: Record<string, Config>; theme: Theme }
>();

const configsOf = (imports: Import[]) =>
  Object.fromEntries(imports.map((i) => [i.id, { ...i.config }]));

/** Same imports (ids, urls, order); only their config may differ. */
const sameImports = (a: Import[], b: Import[]) =>
  a.length === b.length && a.every((x, i) => x.id === b[i]?.id && x.url === b[i]?.url);

/** Remember what a freshly created map loaded (call before the first applyStyle). */
/**
 * Log the map's errors, except the AbortError ("Actor removed") mapbox-gl raises for requests
 * still loading when a map is removed (closing the editor mid-load, or React's dev double mount).
 * Without an "error" listener mapbox-gl console.errors every one of them.
 */
export function logMapErrors(map: mapboxgl.Map) {
  map.on("error", (e: { error?: unknown }) => {
    if (e.error instanceof Error && e.error.name === "AbortError") return;
    console.error(e.error);
  });
}

export function markLoaded(map: mapboxgl.Map, doc: MapDoc, theme: Theme) {
  const imports = buildStyle(doc, theme).imports ?? [];
  loaded.set(map, { imports, live: configsOf(imports), theme });
}

/**
 * The diff compares against the map's whole style, including what terra-draw added at runtime;
 * carry those sources and layers over so the diff leaves them alone.
 */
function keepRuntimeLayers(map: mapboxgl.Map, style: ReturnType<typeof buildStyle>) {
  let current: mapboxgl.StyleSpecification;
  try {
    current = map.getStyle();
  } catch {
    return;
  }
  const own = current.layers.filter((l) => l.id.startsWith(TERRA_PREFIX));
  if (!own.length) return;
  style.sources = { ...style.sources };
  for (const l of own) {
    const src = "source" in l && typeof l.source === "string" ? l.source : null;
    if (src && current.sources[src]) style.sources[src] = current.sources[src];
    style.layers.push(l);
  }
}

/** setStyle with a diff (setPaintProperty etc. under the hood); the camera stays where it is. */
export function applyStyle(
  map: mapboxgl.Map,
  doc: MapDoc,
  theme: Theme,
  skipDrawLayers: string[] = [],
) {
  // buildStyle leaves out the style's own camera, so a full reload keeps the viewer's.
  const style = buildStyle(doc, theme, { skipDrawLayers });
  const next = style.imports ?? [];
  const state = loaded.get(map);
  if (state && state.theme === theme && sameImports(state.imports, next)) {
    for (const imp of next) {
      const want = imp.config ?? {};
      const have = state.live[imp.id] ?? {};
      const schema = map.getSchema(imp.id) as
        Record<string, { default?: unknown }> | null | undefined;
      for (const key of new Set([...Object.keys(want), ...Object.keys(have)])) {
        if (JSON.stringify(want[key]) === JSON.stringify(have[key])) continue;
        try {
          map.setConfigProperty(imp.id, key, key in want ? want[key] : schema?.[key]?.default);
        } catch {
          // Unknown option: ignored by the map, kept in the doc.
        }
      }
      state.live[imp.id] = { ...want };
    }
    style.imports = state.imports;
  } else {
    // A new theme or different imports: a full reload with what the doc says.
    loaded.set(map, { imports: next, live: configsOf(next), theme });
  }
  keepRuntimeLayers(map, style);
  // (The typings mark the font options required; mapbox-gl defaults them.)
  map.setStyle(style, { diff: true } as Parameters<mapboxgl.Map["setStyle"]>[1]);
}

export function MapCanvas({
  children,
  className,
  skipDrawLayers = [],
  onMap,
}: {
  children?: ReactNode;
  className?: string;
  /** Draw layers rendered by the drawing tools instead of the style (the one being edited). */
  skipDrawLayers?: readonly string[];
  onMap?: (map: mapboxgl.Map | null) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<mapboxgl.Map | null>(null);
  const onMapRef = useRef(onMap);
  onMapRef.current = onMap;

  useEffect(() => {
    const { doc, theme } = useEditor.getState();
    if (!container.current || !doc) return;
    const view = doc.view ?? DEFAULT_VIEW;
    const style = buildStyle(doc, theme);
    const m = new mapboxgl.Map({
      container: container.current,
      accessToken: env.NEXT_PUBLIC_MAPBOX_API,
      style: style,
      center: view.center,
      zoom: view.zoom,
      pitch: view.pitch,
      bearing: view.bearing,
      maxPitch: 85,
      // The publish dialog captures a thumbnail from the canvas.
      preserveDrawingBuffer: true,
      attributionControl: true,
    });
    markLoaded(m, doc, theme);
    logMapErrors(m);
    // Zoom and compass are our own (MapControls, top right).
    m.addControl(new mapboxgl.ScaleControl({ unit: units() }), "bottom-left");
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(container.current);
    m.on("load", () => {
      // Development only: lets you poke at the editor map from the console.
      if (process.env.NODE_ENV === "development")
        Object.assign(window, { __mapEditor: m, __mapEditorStore: useEditor });
      setMap(m);
      onMapRef.current?.(m);
    });
    return () => {
      ro.disconnect();
      onMapRef.current?.(null);
      setMap(null);
      m.remove();
    };
    // Created once per editor; later changes go through useStyleSync.
  }, []);

  useStyleSync(map, skipDrawLayers);

  return (
    <MapContext.Provider value={map}>
      <div className={className ?? "absolute inset-0"}>
        {/* mapbox-gl's CSS makes its container position: relative, so size it, don't inset it. */}
        <div ref={container} className="h-full w-full" />
        {map && children}
      </div>
    </MapContext.Provider>
  );
}
