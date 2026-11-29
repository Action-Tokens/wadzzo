"use client";

import "mapbox-gl/dist/mapbox-gl.css";

import {
  ArrowRight,
  Check,
  ChevronLeft,
  HardDrive,
  Layers,
  Loader2,
  Map as MapIcon,
  Minus,
  Moon,
  Navigation2,
  Palette,
  Plus,
  Sun,
  Sunrise,
  Sunset,
} from "lucide-react";
import mapboxgl from "mapbox-gl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import toast from "react-hot-toast";

import {
  CLASSIC_TEMPLATES,
  GALLERY_TEMPLATES,
  localTemplateStyle,
  MAP_LIMITS,
  templateById,
  type MapTemplate,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@wadzzo/ui/poster/dialog";

import { env } from "~/env";
import { api } from "~/utils/api";

/** Dhaka, where most Wadzzo pins are: the previews show a familiar place. */
const PREVIEW_CENTER = "90.4125,23.8103,12.5";

/** A Static Images API picture of a mapbox:// style (null if the URL isn't one). */
export function staticPreviewUrl(
  styleUrl: string,
  size = "320x200",
  at?: { lng: number; lat: number; zoom: number } | null,
) {
  const m = /^mapbox:\/\/styles\/([^/]+)\/([^/?]+)$/.exec(styleUrl);
  if (!m) return null;
  const center = at
    ? `${at.lng.toFixed(4)},${at.lat.toFixed(4)},${Math.min(16, Math.max(0, at.zoom - 1)).toFixed(1)}`
    : PREVIEW_CENTER;
  return `https://api.mapbox.com/styles/v1/${m[1]}/${m[2]}/static/${center}/${size}@2x?attribution=false&logo=false&access_token=${env.NEXT_PUBLIC_MAPBOX_API}`;
}

type TemplateKey = MapTemplate["id"];

/**
 * Static Images ignores basemap settings, so the thumbnails of Standard's colour themes are
 * tinted here. The large preview shows the real thing.
 */
const THUMB_FILTER: Partial<Record<TemplateKey, string>> = {
  faded: "saturate(0.45) brightness(1.06)",
  monochrome: "grayscale(1) brightness(1.04)",
};

const PLACES = [
  { id: "paris", label: "Paris", center: [2.2945, 48.8584], zoom: 15.4, pitch: 60, bearing: -20 },
  { id: "nyc", label: "New York", center: [-74.0105, 40.7075], zoom: 15.2, pitch: 60, bearing: 20 },
  { id: "tokyo", label: "Tokyo", center: [139.7454, 35.6586], zoom: 15.2, pitch: 60, bearing: 0 },
  { id: "globe", label: "Globe", center: [-95, 38], zoom: 1.6, pitch: 0, bearing: 0 },
] as const;
type PlaceId = (typeof PLACES)[number]["id"];

const LIGHTS = [
  { id: "dawn", label: "Dawn", icon: Sunrise },
  { id: "day", label: "Day", icon: Sun },
  { id: "dusk", label: "Dusk", icon: Sunset },
  { id: "night", label: "Night", icon: Moon },
] as const;
type LightId = (typeof LIGHTS)[number]["id"];

const placeById = (id: PlaceId) => PLACES.find((p) => p.id === id)!;

/** What the preview loads: the same style a new map would start with (light theme). */
const previewStyle = (t: MapTemplate) => localTemplateStyle(t, "light") ?? t.styles.light;

function ControlButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "text-foreground hover:bg-foreground/5 grid size-9 place-items-center text-xs font-bold",
        active && "bg-foreground/10",
      )}
    >
      {children}
    </button>
  );
}

/** The large live preview: places, zoom, 3D, compass and (for Standard) the light of day. */
function Preview({ template }: { template: MapTemplate }) {
  const [map, setMap] = useState<mapboxgl.Map | null>(null);
  const [place, setPlace] = useState<PlaceId>("paris");
  const [threeD, setThreeD] = useState(true);
  const [light, setLight] = useState<LightId>("day");
  const [failed, setFailed] = useState(false);
  const shown = useRef(template.id);
  const first = useRef(template);
  const lightRef = useRef<LightId>("day");

  // A callback ref: the dialog's content mounts after this component first renders.
  const attach = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    let m: mapboxgl.Map;
    try {
      const start = placeById("paris");
      m = new mapboxgl.Map({
        container: node,
        accessToken: env.NEXT_PUBLIC_MAPBOX_API,
        style: previewStyle(first.current),
        center: [...start.center],
        zoom: start.zoom,
        pitch: start.pitch,
        bearing: start.bearing,
        attributionControl: false,
      });
    } catch {
      queueMicrotask(() => setFailed(true)); // no WebGL
      return;
    }
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(node);
    // The dialog zooms open; measure again once it's full size (a transform isn't a resize).
    const settled = setTimeout(() => m.resize(), 300);
    setMap(m);
    return () => {
      clearTimeout(settled);
      ro.disconnect();
      m.remove();
      setMap(null);
    };
  }, []);

  useEffect(() => {
    if (!map || shown.current === template.id) return;
    shown.current = template.id;
    // (The typings mark the font options required; mapbox-gl defaults them.)
    map.setStyle(previewStyle(template), { diff: false } as Parameters<
      mapboxgl.Map["setStyle"]
    >[1]);
  }, [map, template]);

  // The chosen light of day carries over to each Standard style once it has loaded.
  useEffect(() => {
    lightRef.current = light;
    if (!map) return;
    const apply = () => {
      if (!templateById(shown.current)?.standard) return;
      try {
        map.setConfigProperty("basemap", "lightPreset", lightRef.current);
      } catch {
        // The style has no such setting.
      }
    };
    map.on("style.load", apply);
    if (map.isStyleLoaded()) apply();
    return () => {
      map.off("style.load", apply);
    };
  }, [map, light]);

  const go = (id: PlaceId) => {
    setPlace(id);
    const p = placeById(id);
    map?.flyTo({
      center: [...p.center],
      zoom: p.zoom,
      pitch: threeD ? p.pitch : 0,
      bearing: p.bearing,
      duration: 1200,
    });
  };

  const panel = "bg-card overflow-hidden rounded-lg shadow-md";

  return (
    <div className="bg-surface-2 relative hidden min-h-0 flex-1 lg:block">
      {/* mapbox-gl's CSS makes its container position: relative, so size it, don't inset it. */}
      <div className="absolute inset-0">
        <div ref={attach} className="h-full w-full" />
      </div>
      {failed && (
        <p className="text-muted-foreground absolute inset-0 grid place-items-center p-6 text-sm">
          The live preview needs WebGL, which this browser doesn&apos;t provide.
        </p>
      )}
      <div
        role="radiogroup"
        aria-label="Preview place"
        className="bg-card absolute top-4 left-1/2 flex -translate-x-1/2 gap-1 rounded-full p-1 shadow-md"
      >
        {PLACES.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={place === p.id}
            onClick={() => go(p.id)}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap",
              place === p.id ? "bg-foreground text-background" : "hover:bg-foreground/5",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="absolute top-4 left-4 space-y-3">
        <div className={cn(panel, "divide-y")}>
          <ControlButton label="Zoom in" onClick={() => map?.zoomIn()}>
            <Plus className="size-4" />
          </ControlButton>
          <ControlButton label="Zoom out" onClick={() => map?.zoomOut()}>
            <Minus className="size-4" />
          </ControlButton>
          <ControlButton
            label="3D view"
            active={threeD}
            onClick={() => {
              setThreeD(!threeD);
              map?.easeTo({ pitch: threeD ? 0 : 60, duration: 500 });
            }}
          >
            3D
          </ControlButton>
          <ControlButton
            label="Reset bearing to north"
            onClick={() => map?.easeTo({ bearing: 0, duration: 500 })}
          >
            <Navigation2 className="size-4 fill-current" />
          </ControlButton>
        </div>
        {template.standard && (
          <div className={panel} role="group" aria-label="Light of day">
            {LIGHTS.map(({ id, label, icon: Icon }) => (
              <ControlButton
                key={id}
                label={label}
                active={light === id}
                onClick={() => setLight(id)}
              >
                <Icon className="size-4" />
              </ControlButton>
            ))}
          </div>
        )}
      </div>
      <p className="bg-card/95 absolute right-6 bottom-6 left-6 rounded-xl px-5 py-4 text-center text-sm shadow-md">
        {template.description}
      </p>
    </div>
  );
}

function Tile({
  template,
  label,
  selected,
  at,
  onSelect,
}: {
  template: MapTemplate;
  label: string;
  selected: boolean;
  at: { lng: number; lat: number; zoom: number };
  onSelect: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const src = staticPreviewUrl(template.styles.light, "240x150", at);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className="group text-center"
    >
      <span
        className={cn(
          "bg-surface-2 relative block aspect-[8/5] overflow-hidden rounded-lg border-2 transition",
          selected ? "border-primary" : "group-hover:border-foreground/30 border-transparent",
        )}
      >
        {src && !failed ? (
          // eslint-disable-next-line @next/next/no-img-element -- Mapbox Static Images
          <img
            src={src}
            alt=""
            loading="lazy"
            style={{ filter: THUMB_FILTER[template.id] }}
            className="h-full w-full object-cover"
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="text-muted-foreground grid h-full place-items-center">
            <MapIcon className="size-7 opacity-40" />
          </span>
        )}
        {selected && <SelectedMark className="absolute inset-0 m-auto" />}
      </span>
      <span className="mt-1.5 block text-xs font-semibold">{label}</span>
    </button>
  );
}

function SelectedMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "bg-primary text-primary-foreground grid size-10 place-items-center rounded-full shadow",
        className,
      )}
    >
      <Check className="size-5" strokeWidth={3} />
    </span>
  );
}

function OptionRow({
  icon,
  title,
  text,
  selected,
  checked,
  busy,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  selected?: boolean;
  /** A row that is picked (a radio) rather than one that opens something. */
  checked?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-pressed={checked === undefined ? undefined : checked}
      className={cn(
        "hover:bg-foreground/5 flex w-full items-center gap-4 rounded-xl border-2 p-3 text-left transition",
        selected ? "border-primary" : "border-transparent",
      )}
    >
      <span className="bg-surface-2 grid size-12 shrink-0 place-items-center rounded-lg">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{title}</span>
        <span className="text-muted-foreground mt-0.5 block text-xs leading-relaxed">{text}</span>
      </span>
      {checked ? (
        <SelectedMark className="size-9 shrink-0" />
      ) : (
        <span className="border-foreground/30 grid size-9 shrink-0 place-items-center rounded-full border">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
        </span>
      )}
    </button>
  );
}

/** Reads a style JSON file the person picked, or says why it can't be used. */
async function readStyleFile(file: File): Promise<{ style: unknown } | { problem: string }> {
  if (file.size > MAP_LIMITS.draftBytes / 2)
    return { problem: "That file is too big for a map style." };
  let style: unknown;
  try {
    style = JSON.parse(await file.text());
  } catch {
    return { problem: "That file isn't valid JSON." };
  }
  const s = style as { version?: unknown; layers?: unknown } | null;
  if (s?.version !== 8 || !Array.isArray(s.layers))
    return { problem: "That isn't a Mapbox style (version 8 with a list of layers)." };
  return { style };
}

/**
 * New map (docs/map-editor §8.1), laid out like Mapbox Studio's "Choose a starting point":
 * starting points on the left, a live preview on the right, then straight into the editor
 * (where the map is renamed).
 */
export function NewMapDialog({
  owner,
  open,
  onOpenChange,
}: {
  owner: "me" | "platform";
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeClassName="bg-card z-10 rounded-full p-2 opacity-100 shadow-md"
        className="flex h-[min(820px,calc(100dvh-2rem))] w-[calc(100vw-2rem)] max-w-[1320px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1320px] lg:flex-row"
      >
        {/* Mounted only while open, so each visit starts fresh. */}
        {open && <StartingPoint owner={owner} onOpenChange={onOpenChange} />}
      </DialogContent>
    </Dialog>
  );
}

function StartingPoint({
  owner,
  onOpenChange,
}: {
  owner: "me" | "platform";
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const utils = api.useUtils();
  const [screen, setScreen] = useState<"main" | "classic">("main");
  const [selected, setSelected] = useState<TemplateKey>("wadzzo-3d");
  const fileInput = useRef<HTMLInputElement>(null);
  const create = api.maps.custom.create.useMutation({
    onSuccess: async (m) => {
      await utils.maps.custom.list.invalidate();
      onOpenChange(false);
      router.push(`/pins/editor/${m.id}`);
    },
    onError: (e) => toast.error(e.message),
  });
  // Stays busy until the editor opens, so a second click can't make a second map.
  const busy = create.isPending || create.isSuccess;
  const template = templateById(selected)!;
  const wadzzo = templateById("wadzzo-3d")!;

  const customize = () => {
    if (!busy) create.mutate({ name: "Untitled map", template: selected, owner });
  };

  const upload = async (file: File) => {
    const read = await readStyleFile(file);
    if ("problem" in read) {
      toast.error(read.problem);
      return;
    }
    const name = file.name.replace(/\.json$/i, "").slice(0, MAP_LIMITS.nameLength);
    create.mutate({ name: name || "Uploaded map", importStyle: read.style, owner });
  };

  return (
    <>
      <div className="flex min-h-0 w-full flex-1 flex-col lg:w-[46%] lg:flex-none">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-10">
          <DialogDescription className="sr-only">
            {owner === "platform" ? "New platform map" : "New map"}: pick where to start. You can
            change everything afterwards.
          </DialogDescription>
          {screen === "main" ? (
            <>
              <DialogTitle className="mb-6 text-center">Choose a starting point</DialogTitle>
              <button
                type="button"
                role="radio"
                aria-checked={selected === wadzzo.id}
                onClick={() => setSelected(wadzzo.id)}
                className={cn(
                  "mb-4 flex w-full items-center gap-4 rounded-xl border-2 p-2 text-left transition",
                  selected === wadzzo.id
                    ? "border-primary"
                    : "border-foreground/10 hover:border-foreground/30",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- Mapbox Static Images */}
                <img
                  src={staticPreviewUrl(wadzzo.styles.light, "240x120") ?? undefined}
                  alt=""
                  className="bg-surface-2 h-16 w-32 shrink-0 rounded-lg object-cover"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{wadzzo.name}</span>
                  <span className="text-muted-foreground mt-0.5 line-clamp-2 block text-xs">
                    {wadzzo.description}
                  </span>
                </span>
                {selected === wadzzo.id && <SelectedMark className="mr-2 size-9 shrink-0" />}
              </button>
              <div
                role="radiogroup"
                aria-label="Starting point"
                className="grid grid-cols-2 gap-3 sm:grid-cols-3"
              >
                {GALLERY_TEMPLATES.map((tile) => (
                  <Tile
                    key={tile.id}
                    template={templateById(tile.id)!}
                    label={tile.label}
                    selected={selected === tile.id}
                    at={{ lng: -74.0105, lat: 40.7075, zoom: 14.5 }}
                    onSelect={() => setSelected(tile.id)}
                  />
                ))}
              </div>
              <h3 className="mt-7 mb-2 text-sm font-bold">Other options</h3>
              <div className="space-y-1">
                <OptionRow
                  icon={<Layers className="size-5" />}
                  title="Classic styles"
                  text="Maps where every layer is yours to edit: streets, outdoors, light, dark, satellite and navigation."
                  onClick={() => {
                    setScreen("classic");
                    setSelected("streets");
                  }}
                />
                <OptionRow
                  icon={<Palette className="size-5" />}
                  title="Start from scratch"
                  text="Build from the ground up with a blank map."
                  selected={selected === "blank"}
                  checked={selected === "blank"}
                  onClick={() => setSelected("blank")}
                />
                <OptionRow
                  icon={<HardDrive className="size-5" />}
                  title="Upload"
                  text="Select a style JSON file to upload."
                  busy={busy && Boolean(create.variables?.importStyle)}
                  onClick={() => fileInput.current?.click()}
                />
                <input
                  ref={fileInput}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file && !busy) void upload(file);
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setScreen("main");
                  setSelected("wadzzo-3d");
                }}
                className="text-muted-foreground hover:text-foreground mb-4 flex items-center gap-1 text-sm font-semibold"
              >
                <ChevronLeft className="size-4" /> Back to options
              </button>
              <DialogTitle>Classic styles</DialogTitle>
              <p className="mt-3 mb-5 text-sm leading-relaxed">
                Maps built layer by layer. Pick one if you want to change every part of the map
                yourself.
              </p>
              <div
                role="radiogroup"
                aria-label="Classic style"
                className="grid grid-cols-2 gap-3 sm:grid-cols-4"
              >
                {CLASSIC_TEMPLATES.map((tile) => (
                  <Tile
                    key={tile.id}
                    template={templateById(tile.id)!}
                    label={tile.label}
                    selected={selected === tile.id}
                    at={{ lng: 4.9, lat: 52.37, zoom: 10 }}
                    onSelect={() => setSelected(tile.id)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
        <div className="bg-surface-2 flex shrink-0 items-center justify-between px-6 py-5 sm:px-10">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="text-muted-foreground hover:text-foreground text-sm font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={customize}
            disabled={busy}
            className="bg-primary text-primary-foreground flex items-center gap-2 rounded-full px-8 py-2.5 text-sm font-bold disabled:opacity-60"
          >
            {busy && <Loader2 className="size-4 animate-spin" />}
            {busy ? "Creating…" : "Customize"}
          </button>
        </div>
      </div>
      <Preview template={template} />
    </>
  );
}
