"use client";

import { Database, Globe2, Images, Layers3, SlidersHorizontal } from "lucide-react";
import type mapboxgl from "mapbox-gl";
import { useEffect, useState } from "react";

import { templateById } from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";

import { AssetsPanel } from "./assets/assets-panel";
import { GlobalPanel } from "./global/global-panel";
import { LayersPanel } from "./layers/layers-panel";
import { SourcesPanel } from "./sources/sources-panel";
import { useEditor } from "./state/editor-store";

/** "mapbox://styles/mapbox/standard-satellite" → "Mapbox Standard Satellite". */
export function importName(url: string | undefined) {
  const slug = url?.split("/").pop() ?? "";
  if (!slug) return "Basemap";
  return slug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .reduce((name, w) => `${name} ${w}`, "Mapbox");
}

/** The basemap(s) the style is built on; a click opens their options next to the sidebar. */
function Imports({ template }: { template: string }) {
  const imports = useEditor((s) => s.doc?.styles[s.theme].imports);
  const selection = useEditor((s) => s.selection);
  const select = useEditor((s) => s.select);
  const rows = imports?.length
    ? imports.map((i) => ({ id: i.id, kind: "Basemap", name: importName(i.url) }))
    : [{ id: "base", kind: "Base style", name: templateById(template)?.name ?? "Imported style" }];
  return (
    <section className="shrink-0 border-t px-3 py-2.5">
      <h3 className="pb-1.5 text-[13px] font-bold">{imports?.length ? "Imports" : "Base"}</h3>
      <ul className="space-y-1">
        {rows.map((r) => {
          const on = selection.kind === "import" && selection.id === r.id;
          return (
            <li key={r.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => select(on ? { kind: null } : { kind: "import", id: r.id })}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition",
                  on ? "bg-primary/15" : "hover:bg-foreground/5",
                )}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-gradient-to-br from-sky-400 to-emerald-500 text-white">
                  <Globe2 className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="text-muted-foreground block text-[11px]">{r.kind}</span>
                  <span className="block truncate text-sm font-semibold">{r.name}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Zoom and where the map is looking, at the foot of the sidebar. */
function ViewStatus({ mapInstance }: { mapInstance: mapboxgl.Map | null }) {
  const [view, setView] = useState<{ zoom: number; lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!mapInstance) return;
    const update = () => {
      const c = mapInstance.getCenter();
      setView({ zoom: mapInstance.getZoom(), lat: c.lat, lng: c.lng });
    };
    update();
    mapInstance.on("move", update);
    return () => void mapInstance.off("move", update);
  }, [mapInstance]);
  return (
    <footer className="bg-muted/60 text-muted-foreground flex h-8 shrink-0 items-center justify-between border-t px-3 font-mono text-[11px]">
      <span title="Zoom">{view ? view.zoom.toFixed(2) : "–"}</span>
      <span title="Map centre (lat, lng)">
        {view ? `${view.lat.toFixed(3)}, ${view.lng.toFixed(3)}` : "–"}
      </span>
    </footer>
  );
}

/**
 * The left sidebar (Mapbox Studio layout): the Layers tab (the map's layers, drawings and the
 * basemap it imports), the Global tab (projection, light, terrain, weather), and the zoom and
 * position at the bottom.
 */
const TABS = [
  { id: "layers", label: "Layers", icon: Layers3 },
  { id: "global", label: "Global", icon: SlidersHorizontal },
  { id: "data", label: "Data", icon: Database },
  { id: "assets", label: "Assets", icon: Images },
] as const;

export function LeftPanel({
  template,
  mapInstance,
}: {
  template: string;
  mapInstance: mapboxgl.Map | null;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("layers");
  return (
    <aside className="bg-card flex w-72 shrink-0 flex-col border-r">
      <div
        role="tablist"
        aria-label="Sidebar"
        className="flex shrink-0 border-b px-1 pt-2.5"
        data-tour="sidebar"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center gap-1 border-b-2 pb-2 text-[12px] transition",
              tab === t.id
                ? "border-foreground font-bold"
                : "text-muted-foreground hover:text-foreground border-transparent font-medium",
            )}
          >
            <t.icon className="size-3.5 shrink-0" />
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>
      {tab === "layers" ? (
        <>
          <LayersPanel />
          <Imports template={template} />
        </>
      ) : tab === "global" ? (
        <GlobalPanel mapInstance={mapInstance} />
      ) : tab === "data" ? (
        <SourcesPanel />
      ) : (
        <AssetsPanel />
      )}
      <ViewStatus mapInstance={mapInstance} />
    </aside>
  );
}
