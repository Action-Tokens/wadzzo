"use client";

import {
  ChevronDown,
  ChevronsLeft,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Map as MapIcon,
  Pencil,
  Plus,
  Settings2,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";

import { mapStylePath } from "@wadzzo/map-style";
import { useMapPicture, type PictureAt } from "@wadzzo/ui/lib/map-snapshot";
import { useState, useSyncExternalStore } from "react";
import toast from "react-hot-toast";

import { DEFAULT_MAP, layerVisibleOnMap } from "@wadzzo/map-style";
import { Sheet, SheetContent, SheetTitle } from "@wadzzo/ui/components/sheet";
import { Skeleton } from "@wadzzo/ui/components/skeleton";
import { cn } from "@wadzzo/ui/lib/cn";
import { LayerBadge } from "@wadzzo/ui/patterns/layer-icon";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import { Button } from "@wadzzo/ui/poster/button";

import { MAP_STYLE_2D, setMapMode, useMapMode, useShownMap3d } from "~/components/map-kit/map-mode";
import { LayerDialog } from "~/features/pins/layers/layer-dialog";
import {
  REGULAR,
  useBrandLayers,
  useSelectedLayer,
  type BrandLayer,
} from "~/features/pins/layers/selected-layer";
import { api } from "~/utils/api";

import { setActiveMap, type ActiveMap, type AvailableMap } from "./active-map";
import { staticPreviewUrl } from "./new-map-dialog";

/**
 * Maps & layers on `/pins` (docs/superpowers/specs/2026-12-05-maps-and-layers-panel-design.md):
 * one panel for the custom map shown and the pin layers on it. Each map lists the layers that
 * show on it (its own and those on every map). The map you see is the map you picked: a map
 * row, or a layer inside a map that isn't open. The eyes only add pins; they never change it.
 */

/* ---------------------------------------------------------------------------------------- */
/* Open / folded, per device                                                                  */

const OPEN_KEY = "wadzzo-brand-maps-panel";
const subs = new Set<() => void>();
let openMemory: boolean | null = null;

function readOpen(): boolean {
  if (openMemory !== null) return openMemory;
  try {
    return window.localStorage.getItem(OPEN_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setMapsPanelOpen(open: boolean) {
  openMemory = open;
  try {
    window.localStorage.setItem(OPEN_KEY, open ? "1" : "0");
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  subs.forEach((l) => l());
}

function subscribeOpen(l: () => void) {
  subs.add(l);
  return () => void subs.delete(l);
}

/**
 * Whether the panel is open. On a phone it opens as a sheet and starts closed (the stored
 * choice is the desktop one).
 */
export function useMapsPanelOpen() {
  const stored = useSyncExternalStore(subscribeOpen, readOpen, () => false);
  const wide = useWide();
  const [phoneOpen, setPhoneOpen] = useState(false);
  return wide
    ? { open: stored, wide, setOpen: setMapsPanelOpen }
    : { open: phoneOpen, wide, setOpen: setPhoneOpen };
}

const WIDE = "(min-width: 1024px)";
function useWide() {
  return useSyncExternalStore(
    (l) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", l);
      return () => mq.removeEventListener("change", l);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/* ---------------------------------------------------------------------------------------- */
/* The toolbar button                                                                         */

/** Names what's open ("Map A · Food stalls") and opens or folds the panel. */
export function MapsLayersButton({
  active,
  creatorId,
  open,
  onToggle,
  className,
}: {
  active: ActiveMap;
  creatorId?: string;
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const selected = useSelectedLayer((s) => s.id);
  const shown = useSelectedLayer((s) => s.shown);
  const layers = useBrandLayers(creatorId).data ?? [];
  const layer = layers.find((l) => l.id === selected) ?? null;
  const mapName = active.map?.name ?? "Default";
  const alsoShown = shown.filter((k) => k !== (selected ?? REGULAR)).length;
  return (
    <Button
      type="button"
      variant="outline"
      aria-expanded={open}
      aria-label={`Maps and layers: ${mapName}, ${layer?.name ?? "no layer"}`}
      onClick={onToggle}
      className={cn(className, layer && "border-2")}
      style={layer ? { borderColor: layer.color } : undefined}
    >
      {active.loading ? (
        <Loader2 className="animate-spin" />
      ) : layer ? (
        <LayerBadge icon={layer.icon} color={layer.color} size={20} />
      ) : (
        <MapIcon />
      )}
      <span className="hidden max-w-48 truncate sm:inline">
        {mapName}
        <span className="text-muted-foreground"> · {layer?.name ?? "No layer"}</span>
      </span>
      {alsoShown > 0 && (
        <span
          className="bg-primary text-primary-foreground rounded-full px-1.5 text-[10px] leading-4 font-semibold"
          aria-label={`and ${alsoShown} more shown`}
        >
          +{alsoShown}
        </span>
      )}
      <ChevronDown className={cn("opacity-60 transition-transform", open && "rotate-180")} />
    </Button>
  );
}

/* ---------------------------------------------------------------------------------------- */
/* The panel                                                                                  */

type Props = {
  active: ActiveMap;
  /** An admin acting for a brand (Admin › All maps): that brand's maps and layers. */
  creatorId?: string;
  /** False when an admin acts for a brand: a map made here would be the admin's own. */
  canCreate?: boolean;
  /** Where the map is looking, for Default's picture. */
  previewAt?: () => { lng: number; lat: number; zoom: number } | null;
  /** Drops on the map by layer id (REGULAR for no layer), once the brand's pins have loaded. */
  counts?: ReadonlyMap<string, DropCount>;
  onClose: () => void;
};

export type DropCount = { pins: number; hotspots: number };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "3 pins · 1 hotspot" (what's left out is zero); empty when there's nothing. */
export function countLine(c: DropCount) {
  return [c.pins && plural(c.pins, "pin"), c.hotspots && plural(c.hotspots, "hotspot")]
    .filter(Boolean)
    .join(" · ");
}

/** Docked on the left of the map on a desktop; a sheet from the bottom on a phone. */
export function MapsLayersPanel({
  wide,
  open,
  ...props
}: Props & { wide: boolean; open: boolean }) {
  if (wide)
    return open ? (
      <aside
        aria-label="Maps and layers"
        className="bg-card pointer-events-auto flex max-h-full w-80 flex-col overflow-hidden rounded-xl border shadow-lg"
      >
        <PanelBody {...props} />
      </aside>
    ) : null;
  return (
    <Sheet open={open} onOpenChange={(o) => !o && props.onClose()}>
      <SheetContent side="bottom" className="max-h-[80dvh] gap-0 rounded-t-2xl p-0">
        <SheetTitle className="sr-only">Maps and layers</SheetTitle>
        <PanelBody {...props} />
      </SheetContent>
    </Sheet>
  );
}

type MapEntry = { id: string; map: AvailableMap | null; platform: boolean };

function PanelBody({ active, creatorId, canCreate = true, previewAt, counts, onClose }: Props) {
  const list = useBrandLayers(creatorId);
  const layers = list.data ?? [];
  const selected = useSelectedLayer((s) => s.id);
  const selectLayer = useSelectedLayer((s) => s.set);
  const shown = useSelectedLayer((s) => s.shown);
  const toggleShown = useSelectedLayer((s) => s.toggleShown);
  const pickedHidden = useSelectedLayer((s) => s.pickedHidden);
  const togglePickedHidden = useSelectedLayer((s) => s.togglePickedHidden);
  // undefined: no dialog; null: New layer; a layer: editing it.
  const [dialog, setDialog] = useState<BrandLayer | null | undefined>(undefined);
  // Maps unfolded by hand (the open one always is).
  const [unfolded, setUnfolded] = useState<string[]>([]);
  const mode = useMapMode();
  const can3d = useShownMap3d();
  const { resolvedTheme } = useTheme();
  // Default's picture shows where the map is looking when the panel opens or the map changes.
  const [view, setView] = useState(() => ({ mapId: active.id, at: previewAt?.() ?? null }));
  if (view.mapId !== active.id) setView({ mapId: active.id, at: previewAt?.() ?? null });
  const defaultThumb = staticPreviewUrl(
    MAP_STYLE_2D[resolvedTheme === "dark" ? "dark" : "light"],
    "160x120",
    view.at,
  );
  const router = useRouter();
  const utils = api.useUtils();
  const customize = api.maps.custom.create.useMutation({
    onSuccess: async (m) => {
      await utils.maps.custom.available.invalidate();
      router.push(`/pins/editor/${m.id}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const maps: MapEntry[] = [
    { id: DEFAULT_MAP, map: null, platform: false },
    ...active.maps.mine.map((m) => ({ id: m.id, map: m, platform: false })),
    ...active.maps.platform.map((m) => ({ id: m.id, map: m, platform: true })),
  ];
  const layersOn = (mapId: string) => layers.filter((l) => layerVisibleOnMap(l.mapIds, mapId));
  /** A layer's drops (REGULAR: no layer): what the map has loaded, else the server's count. */
  const countOf = (key: string): DropCount => {
    const loaded = counts?.get(key);
    if (loaded) return loaded;
    if (counts) return { pins: 0, hotspots: 0 };
    const l = layers.find((x) => x.id === key);
    return l ? { pins: l.pins, hotspots: l.hotspots } : { pins: 0, hotspots: 0 };
  };

  /** Opens a map; a draft can't be opened, so it unfolds to say it needs publishing. */
  const openMap = (e: MapEntry) => {
    if (e.map && !e.map.published) {
      setUnfolded((u) => (u.includes(e.id) ? u : [...u, e.id]));
      return;
    }
    setActiveMap(e.id);
  };
  /** A layer row: on the open map it's picked; elsewhere its map opens with it picked. */
  const pickLayer = (e: MapEntry, id: string | null) => {
    if (e.id !== active.id) {
      if (e.map && !e.map.published) return;
      setActiveMap(e.id);
    }
    selectLayer(id);
  };

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b pr-1.5 pl-3">
        <Layers className="text-muted-foreground size-4" />
        <h2 className="ml-1 min-w-0 flex-1 truncate text-sm font-semibold">Maps & layers</h2>
        <Segmented
          label="View"
          size="sm"
          value={can3d ? mode : "2d"}
          onChange={setMapMode}
          className="mr-1"
          options={[
            { id: "2d", label: "2D", title: "Flat map" },
            {
              id: "3d",
              label: "3D",
              disabled: !can3d,
              title: can3d ? "Tilt the map and raise buildings" : "This map has no 3D view",
            },
          ]}
        />
        <Button asChild size="icon-sm" variant="ghost" aria-label="Manage maps" title="Manage maps">
          <Link href="/pins/editor">
            <Settings2 />
          </Link>
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Fold the panel"
          title="Fold"
          onClick={onClose}
        >
          <ChevronsLeft />
        </Button>
      </div>
      <p className="text-muted-foreground shrink-0 px-3 pt-2 text-[11px] leading-snug">
        Pick a map to see its design, and a layer to work in: new drops go there. Turn on{" "}
        <Eye className="inline size-3" aria-hidden /> to see other layers too.
      </p>

      {active.loading || list.isLoading ? (
        <PanelSkeleton />
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {maps.map((e) => {
            const isOpen = e.id === active.id;
            const unfold = isOpen || unfolded.includes(e.id);
            const draft = e.map ? !e.map.published : false;
            const here = layersOn(e.id);
            return (
              <li
                key={e.id}
                className={cn("rounded-lg", isOpen && "bg-primary/5 ring-primary/40 ring-1")}
              >
                <MapRow
                  entry={e}
                  open={isOpen}
                  unfolded={unfold}
                  draft={draft}
                  detail={[
                    plural(here.length, "layer"),
                    countLine(
                      [REGULAR, ...here.map((l) => l.id)].reduce(
                        (sum, key) => {
                          const c = countOf(key);
                          return { pins: sum.pins + c.pins, hotspots: sum.hotspots + c.hotspots };
                        },
                        { pins: 0, hotspots: 0 },
                      ),
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  thumb={e.map ? e.map.thumbnailUrl : defaultThumb}
                  // No thumbnail: a picture drawn from the published style, where the map looks.
                  styleUrl={
                    e.map?.published
                      ? mapStylePath(
                          e.map.id,
                          resolvedTheme === "dark" ? "dark" : "light",
                          e.map.publishedVersion,
                        )
                      : null
                  }
                  at={view.at}
                  onOpen={() => openMap(e)}
                  onFold={() =>
                    setUnfolded((u) =>
                      u.includes(e.id) ? u.filter((x) => x !== e.id) : [...u, e.id],
                    )
                  }
                  customize={
                    !e.map && canCreate
                      ? {
                          busy: customize.isPending,
                          run: () =>
                            customize.mutate({
                              name: "My map",
                              template: "wadzzo-3d",
                              owner: "me",
                            }),
                        }
                      : undefined
                  }
                />
                {unfold && (
                  <ul className="space-y-0.5 pr-1 pb-1.5 pl-3">
                    {draft && e.map && <PublishFirst mapId={e.map.id} />}
                    {here.map((l) => (
                      <LayerRow
                        key={l.id}
                        name={l.name}
                        detail={countLine(countOf(l.id)) || "Empty"}
                        badge={<LayerBadge icon={l.icon} color={l.color} size={22} />}
                        shared={l.mapIds.length === 0}
                        picked={isOpen && selected === l.id}
                        eye={isOpen ? eyeFor(l.id, l.name) : undefined}
                        disabled={draft}
                        onPick={() => pickLayer(e, l.id)}
                        onEdit={() => setDialog(l)}
                      />
                    ))}
                    <LayerRow
                      name="No layer"
                      detail={countLine(countOf(REGULAR)) || "Your regular pins"}
                      badge={
                        <span className="bg-muted flex size-[22px] shrink-0 items-center justify-center rounded-full">
                          <Layers className="size-3" />
                        </span>
                      }
                      picked={isOpen && selected === null}
                      eye={isOpen ? eyeFor(REGULAR, "your regular pins") : undefined}
                      disabled={draft}
                      onPick={() => pickLayer(e, null)}
                    />
                  </ul>
                )}
              </li>
            );
          })}
          {list.isError && (
            <li className="text-destructive px-2 py-1 text-xs">Couldn&apos;t load your layers.</li>
          )}
        </ul>
      )}

      <div className={cn("grid shrink-0 gap-2 border-t p-2.5", canCreate && "grid-cols-2")}>
        <Button size="sm" className="w-full" onClick={() => setDialog(null)}>
          <Plus /> New layer
        </Button>
        {canCreate && (
          <Button asChild size="sm" variant="outline" className="w-full">
            <Link href="/pins/editor?new=1">
              <MapIcon /> New map
            </Link>
          </Button>
        )}
      </div>

      {dialog !== undefined && (
        <LayerDialog
          key={dialog?.id ?? "new"}
          creatorId={creatorId}
          layer={dialog ?? undefined}
          // A new layer goes on the map that's open (Default included).
          defaultMapIds={[active.id]}
          onClose={() => setDialog(undefined)}
          onSaved={(l) => {
            setDialog(undefined);
            // A new layer is picked straight away, so what's made next goes in it.
            if (!dialog) selectLayer(l.id);
          }}
          onDeleted={(id) => {
            setDialog(undefined);
            if (selected === id) selectLayer(null);
            if (shown.includes(id)) toggleShown(id);
          }}
        />
      )}
    </>
  );

  /**
   * The eye: show or hide this layer's drops. The picked layer (No layer included) is shown
   * unless its eye is switched off; new drops still go in it.
   */
  function eyeFor(key: string, name: string) {
    const inIt = key === (selected ?? REGULAR);
    const on = inIt ? !pickedHidden : shown.includes(key);
    return (
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-pressed={on}
        aria-label={on ? `Hide ${name}` : `Show ${name}`}
        title={
          inIt
            ? on
              ? "Hide (new drops still go in it)"
              : "Hidden: new drops still go in it"
            : on
              ? "Hide"
              : "Show on the map too"
        }
        className={cn("shrink-0", on ? "text-primary" : "text-muted-foreground")}
        onClick={() => (inIt ? togglePickedHidden() : toggleShown(key))}
      >
        {on ? <Eye /> : <EyeOff />}
      </Button>
    );
  }
}

const loadMapbox = () => import("mapbox-gl");

/** A map: thumbnail, name, Live / Draft / Platform, its layer count, and Edit. */
function MapRow({
  entry,
  open,
  unfolded,
  draft,
  detail,
  thumb: thumbnailUrl,
  styleUrl,
  at,
  onOpen,
  onFold,
  customize,
}: {
  entry: MapEntry;
  open: boolean;
  unfolded: boolean;
  draft: boolean;
  /** "2 layers · 14 pins". */
  detail: string;
  thumb: string | null;
  styleUrl: string | null;
  at: PictureAt | null;
  onOpen: () => void;
  onFold: () => void;
  customize?: { busy: boolean; run: () => void };
}) {
  const name = entry.map?.name ?? "Default";
  const { src: thumb, drawing } = useMapPicture({
    thumbnailUrl,
    styleUrl,
    at,
    token: process.env.NEXT_PUBLIC_MAPBOX_API,
    load: loadMapbox,
  });
  const tags = [entry.map?.isLive && "Live", draft && "Draft", entry.platform && "Platform"].filter(
    Boolean,
  ) as string[];
  return (
    <div className="group flex items-center gap-1 p-1">
      <button
        type="button"
        role="radio"
        aria-checked={open}
        onClick={onOpen}
        title={draft ? "Not published yet: publish it to add layers" : `Show ${name}`}
        className="hover:bg-accent flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1 text-left"
      >
        <span
          className={cn(
            "bg-muted relative flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border-2",
            open ? "border-primary" : "border-transparent",
            draft && "opacity-50",
          )}
        >
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element -- S3 thumbnail, Mapbox static image or a drawn picture
            <img src={thumb} alt="" loading="lazy" className="size-full object-cover" />
          ) : drawing ? (
            <Skeleton className="absolute inset-0 rounded-none" />
          ) : (
            <MapIcon className="text-muted-foreground size-4" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm", open ? "font-semibold" : "font-medium")}>
            {name}
          </span>
          <span className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
            {tags.map((t) => (
              <span
                key={t}
                className={cn(
                  "rounded-full px-1.5 leading-4 font-semibold",
                  t === "Live" ? "bg-primary text-primary-foreground" : "bg-muted",
                )}
              >
                {t}
              </span>
            ))}
            <span className="truncate">{detail}</span>
          </span>
        </span>
      </button>
      {entry.map ? (
        <Button
          asChild
          size="icon-sm"
          variant="ghost"
          className="opacity-60 group-hover:opacity-100"
        >
          <Link href={`/pins/editor/${entry.map.id}`} aria-label={`Edit ${name}`} title="Edit map">
            <Pencil />
          </Link>
        </Button>
      ) : customize ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={customize.busy}
          aria-label="Customize this map"
          title="Default can't be changed: make your own map from it"
          className="opacity-60 group-hover:opacity-100"
          onClick={customize.run}
        >
          {customize.busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
        </Button>
      ) : null}
      {!open && (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-expanded={unfolded}
          aria-label={unfolded ? `Fold ${name}'s layers` : `Show ${name}'s layers`}
          onClick={onFold}
        >
          <ChevronDown className={cn("transition-transform", !unfolded && "-rotate-90")} />
        </Button>
      )}
    </div>
  );
}

/** A layer inside a map: pick it (and its map), its eye on the open map, and Edit. */
function LayerRow({
  name,
  detail,
  badge,
  shared,
  picked,
  eye,
  disabled,
  onPick,
  onEdit,
}: {
  name: string;
  detail: string;
  badge: React.ReactNode;
  shared?: boolean;
  picked: boolean;
  eye?: React.ReactNode;
  disabled?: boolean;
  onPick: () => void;
  onEdit?: () => void;
}) {
  return (
    <li className="flex items-center gap-0.5">
      {eye ?? <span className="w-8 shrink-0" />}
      <button
        type="button"
        role="radio"
        aria-checked={picked}
        disabled={disabled}
        onClick={onPick}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left disabled:cursor-not-allowed",
          picked ? "bg-primary/15" : "hover:bg-accent",
        )}
      >
        {badge}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[13px]", picked && "font-semibold")}>
            {name}
          </span>
          <span className="text-muted-foreground block truncate text-[11px]">{detail}</span>
        </span>
        {shared && (
          <span className="bg-muted text-muted-foreground shrink-0 rounded-full px-1.5 text-[10px] leading-4 font-semibold">
            All maps
          </span>
        )}
      </button>
      {onEdit && (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Edit ${name}`}
          className="shrink-0"
          onClick={onEdit}
        >
          <Pencil />
        </Button>
      )}
    </li>
  );
}

/** Inside a draft map: it can't be shown or get layers until it's published. */
function PublishFirst({ mapId }: { mapId: string }) {
  return (
    <li className="mb-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
      <p className="flex items-start gap-2 text-xs leading-snug">
        <TriangleAlert className="mt-px size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          <span className="block font-semibold">Not published yet</span>
          <span className="text-muted-foreground">
            Publish this map to show it here and add layers to it.
          </span>
        </span>
      </p>
      <Button asChild size="sm" variant="outline" className="mt-2 h-7 w-full text-xs">
        <Link href={`/pins/editor/${mapId}`}>
          <Pencil /> Open editor to publish
        </Link>
      </Button>
    </li>
  );
}

/** While the maps and layers load: the open map with a few layers, then a few closed maps. */
function PanelSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading maps and layers"
      className="min-h-0 flex-1 space-y-1 overflow-hidden p-2"
    >
      <div className="ring-border rounded-lg ring-1">
        <SkeletonMapRow />
        <div className="space-y-1.5 pr-2 pb-2.5 pl-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="size-6 shrink-0 rounded-full" />
              <Skeleton className="size-[22px] shrink-0 rounded-full" />
              <div className="flex-1 space-y-1">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-2.5 w-14" />
              </div>
            </div>
          ))}
        </div>
      </div>
      {[0, 1, 2].map((i) => (
        <SkeletonMapRow key={i} />
      ))}
    </div>
  );
}

function SkeletonMapRow() {
  return (
    <div className="flex items-center gap-2.5 p-2">
      <Skeleton className="h-10 w-14 shrink-0" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-2.5 w-16" />
      </div>
    </div>
  );
}
