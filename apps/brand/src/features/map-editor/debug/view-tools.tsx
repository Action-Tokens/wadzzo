"use client";

import { Eye, Pin, X } from "lucide-react";
import type mapboxgl from "mapbox-gl";
import { useEffect, useState } from "react";

import { cn } from "@wadzzo/ui/lib/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/poster/popover";
import { Switch } from "@wadzzo/ui/components/switch";

import { TERRA_PREFIX } from "../draw/terra";
import { useEditor } from "../state/editor-store";

/** Colour vision previews: SVG colour matrices (Machado et al. 2009, severity 1). */
const VISION = [
  { id: "normal", label: "Normal", matrix: null },
  {
    id: "protanopia",
    label: "Protanopia (no red)",
    matrix: "0.152 1.053 -0.205 0 0 0.115 0.786 0.099 0 0 -0.004 -0.048 1.052 0 0 0 0 0 1 0",
  },
  {
    id: "deuteranopia",
    label: "Deuteranopia (no green)",
    matrix: "0.367 0.861 -0.228 0 0 0.280 0.673 0.047 0 0 -0.012 0.043 0.969 0 0 0 0 0 1 0",
  },
  {
    id: "tritanopia",
    label: "Tritanopia (no blue)",
    matrix: "1.256 -0.077 -0.179 0 0 -0.078 0.931 0.148 0 0 0.005 0.691 0.304 0 0 0 0 0 1 0",
  },
  {
    id: "greyscale",
    label: "Greyscale",
    matrix: "0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0 0 0 1 0",
  },
] as const;
type Vision = (typeof VISION)[number]["id"];

type Debug = { tiles: boolean; collisions: boolean; overdraw: boolean };

/** Mapbox's own debug drawing (tile edges, label boxes, overdraw). */
function showDebug(map: mapboxgl.Map, debug: Debug) {
  map.showTileBoundaries = debug.tiles;
  map.showCollisionBoxes = debug.collisions;
  map.showOverdrawInspector = debug.overdraw;
}

/** The filters the colour previews use, defined once on the page. */
function VisionFilters() {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      {VISION.filter((v) => v.matrix).map((v) => (
        <filter key={v.id} id={`wz-vision-${v.id}`} colorInterpolationFilters="linearRGB">
          <feColorMatrix type="matrix" values={v.matrix!} />
        </filter>
      ))}
    </svg>
  );
}

/**
 * The map's View menu (Maputnik's debug tools): inspect features, tile boundaries, label
 * collision boxes, overdraw, and colour vision previews. Nothing here changes the map itself.
 */
export function ViewMenu({ map, className }: { map: mapboxgl.Map; className?: string }) {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const [debug, setDebug] = useState<Debug>({ tiles: false, collisions: false, overdraw: false });
  const [vision, setVision] = useState<Vision>("normal");

  useEffect(() => showDebug(map, debug), [map, debug]);
  useEffect(() => {
    const canvas = map.getCanvas();
    canvas.style.filter = vision === "normal" ? "" : `url(#wz-vision-${vision})`;
    return () => {
      canvas.style.filter = "";
    };
  }, [map, vision]);

  const active = tool === "inspect" || vision !== "normal" || Object.values(debug).some(Boolean);
  const row = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => (
    <label className="flex items-center justify-between gap-3 py-1 text-xs">
      <span>
        {label}
        {hint && <span className="text-muted-foreground block text-[11px]">{hint}</span>}
      </span>
      <Switch checked={on} onCheckedChange={set} aria-label={label} />
    </label>
  );

  return (
    <>
      <VisionFilters />
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="View options"
            title="View: inspect, debug, colour vision"
            className={cn(className, active && "text-primary")}
          >
            <Eye className="size-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" side="left" className="w-64 space-y-2 p-3">
          <h3 className="text-[11px] font-bold tracking-wide uppercase">View</h3>
          {row(
            "Inspect features",
            tool === "inspect",
            (v) => setTool(v ? "inspect" : "select"),
            "Hover the map to see what's drawn there (I)",
          )}
          {row("Tile boundaries", debug.tiles, (v) => setDebug({ ...debug, tiles: v }))}
          {row("Label collision boxes", debug.collisions, (v) =>
            setDebug({ ...debug, collisions: v }),
          )}
          {row(
            "Overdraw",
            debug.overdraw,
            (v) => setDebug({ ...debug, overdraw: v }),
            "Brighter = drawn more often",
          )}
          <h3 className="pt-1 text-[11px] font-bold tracking-wide uppercase">Colour vision</h3>
          <div role="radiogroup" aria-label="Colour vision" className="space-y-0.5">
            {VISION.map((v) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={vision === v.id}
                onClick={() => setVision(v.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs",
                  vision === v.id ? "bg-primary/15 font-semibold" : "hover:bg-foreground/5",
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
          <p className="text-muted-foreground text-[11px] leading-snug">
            Previews only: viewers see the map as it is.
          </p>
        </PopoverContent>
      </Popover>
    </>
  );
}

type Found = {
  layer: string;
  sourceLayer?: string;
  geometry: string;
  props: [string, unknown][];
};

/** What's drawn under a point: one entry per layer, without the drawing tools' own layers. */
function featuresAt(map: mapboxgl.Map, point: mapboxgl.PointLike): Found[] {
  let raw: mapboxgl.GeoJSONFeature[];
  try {
    raw = map.queryRenderedFeatures(point);
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const out: Found[] = [];
  for (const f of raw) {
    const layer = f.layer?.id ?? "?";
    if (layer.startsWith(TERRA_PREFIX) || seen.has(layer)) continue;
    seen.add(layer);
    out.push({
      layer,
      sourceLayer: f.sourceLayer ?? undefined,
      geometry: f.geometry.type,
      props: Object.entries(f.properties ?? {}).slice(0, 12),
    });
    if (out.length >= 8) break;
  }
  return out;
}

/**
 * Inspect mode: what's under the pointer (layer, data layer, geometry, properties). A click pins
 * the card; a layer name selects that layer when it's one of the map's own.
 */
export function InspectOverlay({ map }: { map: mapboxgl.Map }) {
  const on = useEditor((s) => s.tool === "inspect");
  const select = useEditor((s) => s.select);
  const ownLayers = useEditor((s) => s.doc?.styles[s.theme].layers);
  const [at, setAt] = useState<{ x: number; y: number; found: Found[] } | null>(null);
  const [pinned, setPinned] = useState(false);

  // Leaving inspect mode forgets the card.
  useEffect(() => {
    if (!on) return;
    return () => {
      setAt(null);
      setPinned(false);
    };
  }, [on]);

  useEffect(() => {
    if (!on) return;
    map.getCanvas().style.cursor = "crosshair";
    const move = (e: mapboxgl.MapMouseEvent) => {
      if (pinned) return;
      setAt({ x: e.point.x, y: e.point.y, found: featuresAt(map, e.point) });
    };
    const click = (e: mapboxgl.MapMouseEvent) => {
      setAt({ x: e.point.x, y: e.point.y, found: featuresAt(map, e.point) });
      setPinned(true);
    };
    map.on("mousemove", move);
    map.on("click", click);
    return () => {
      map.getCanvas().style.cursor = "";
      map.off("mousemove", move);
      map.off("click", click);
    };
  }, [map, on, pinned]);

  if (!on || !at) return null;
  const width = map.getContainer().clientWidth;
  const left = at.x + 300 > width ? at.x - 296 : at.x + 16;
  return (
    <div
      role="dialog"
      aria-label="Features here"
      style={{ left, top: Math.max(8, at.y - 20) }}
      className={cn(
        "bg-card/95 absolute z-20 max-h-[60%] w-72 overflow-y-auto rounded-lg border p-2 text-[11px] shadow-lg backdrop-blur",
        !pinned && "pointer-events-none",
      )}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="font-bold">
          {at.found.length
            ? `${at.found.length} layer${at.found.length === 1 ? "" : "s"} here`
            : "Nothing here"}
        </span>
        {pinned ? (
          <button
            type="button"
            aria-label="Unpin"
            onClick={() => setPinned(false)}
            className="hover:bg-foreground/5 grid size-5 place-items-center rounded"
          >
            <X className="size-3" />
          </button>
        ) : (
          <span className="text-muted-foreground flex items-center gap-1">
            <Pin className="size-3" /> click to pin
          </span>
        )}
      </div>
      <ul className="space-y-1.5">
        {at.found.map((f) => {
          const own = ownLayers?.some((l) => l.id === f.layer);
          return (
            <li key={f.layer} className="border-t pt-1">
              <button
                type="button"
                disabled={!own}
                onClick={() => select({ kind: "layer", id: f.layer })}
                className="enabled:text-primary text-left font-mono font-semibold enabled:hover:underline"
              >
                {f.layer}
              </button>
              <span className="text-muted-foreground">
                {" "}
                · {f.geometry}
                {f.sourceLayer ? ` · ${f.sourceLayer}` : ""}
              </span>
              {f.props.length > 0 && (
                <dl className="mt-0.5 grid grid-cols-[auto_1fr] gap-x-2">
                  {f.props.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground font-mono">{k}</dt>
                      <dd className="truncate font-mono">{String(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
