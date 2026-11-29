"use client";

import {
  Check,
  ChevronDown,
  Loader2,
  Map as MapIcon,
  Pencil,
  Plus,
  Settings2,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import toast from "react-hot-toast";

import { DEFAULT_MAP } from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import { Button } from "@wadzzo/ui/poster/button";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/poster/popover";

import { MAP_STYLE_2D, setMapMode, useMapMode, useShownMap3d } from "~/components/map-kit/map-mode";
import { api } from "~/utils/api";

import { staticPreviewUrl } from "./new-map-dialog";
import { setActiveMap, type ActiveMap, type AvailableMap } from "./active-map";

/**
 * The `/pins` Map menu (docs/map-editor §7.1): one button for everything about the map itself.
 * Which map (Default, the brand's maps, the platform's), 2D / 3D, and editing or making maps.
 */
export function MapMenu({
  active,
  canCreate = true,
  previewAt,
  className,
}: {
  active: ActiveMap;
  /** Where the map is looking, for the Default tile's picture. */
  previewAt?: () => { lng: number; lat: number; zoom: number } | null;
  /** False when an admin acts for a brand: a map made here would be the admin's own. */
  canCreate?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<{ lng: number; lat: number; zoom: number } | null>(null);
  const mode = useMapMode();
  const can3d = useShownMap3d();
  const { resolvedTheme } = useTheme();
  const defaultThumb = staticPreviewUrl(
    MAP_STYLE_2D[resolvedTheme === "dark" ? "dark" : "light"],
    "240x180",
    view,
  );
  const router = useRouter();
  const utils = api.useUtils();
  const create = api.maps.custom.create.useMutation({
    onSuccess: async (m) => {
      await utils.maps.custom.available.invalidate();
      router.push(`/pins/editor/${m.id}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const pick = (id: string) => {
    setActiveMap(id);
    setOpen(false);
  };
  const { mine, platform } = active.maps;
  const name = active.map?.name ?? "Default";
  const heading = "text-muted-foreground text-[11px] font-semibold tracking-wider uppercase";

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) setView(previewAt?.() ?? null);
        setOpen(o);
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={className} aria-label={`Map: ${name}`}>
          {active.loading ? <Loader2 className="animate-spin" /> : <MapIcon />}
          <span className="hidden max-w-32 truncate sm:inline">{name}</span>
          <ChevronDown className="opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,360px)] p-0">
        <div className="max-h-[min(60vh,420px)] space-y-3 overflow-y-auto p-3">
          <section>
            <p className={heading}>Map</p>
            <div className="mt-1.5 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Map">
              <MapTile
                name="Default"
                thumb={defaultThumb}
                on={active.id === DEFAULT_MAP}
                onPick={() => pick(DEFAULT_MAP)}
              />
              {mine.map((m) => (
                <MapTile key={m.id} map={m} on={active.id === m.id} onPick={() => pick(m.id)} />
              ))}
              {canCreate && (
                <Link
                  href="/pins/editor?new=1"
                  className="text-muted-foreground hover:text-foreground hover:border-foreground/40 flex aspect-[4/3] flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-xs font-medium"
                >
                  <Plus className="size-4" /> New map
                </Link>
              )}
            </div>
          </section>
          {platform.length > 0 && (
            <section>
              <p className={heading}>From the platform</p>
              <div className="mt-1.5 grid grid-cols-3 gap-2" role="radiogroup">
                {platform.map((m) => (
                  <MapTile key={m.id} map={m} on={active.id === m.id} onPick={() => pick(m.id)} />
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t px-3 py-2.5">
          <div>
            <p className="text-sm font-medium">View</p>
            <p className="text-muted-foreground text-xs">
              {can3d ? "3D tilts the map and raises buildings" : "This map has no 3D view"}
            </p>
          </div>
          <Segmented
            label="View"
            value={can3d ? mode : "2d"}
            onChange={setMapMode}
            options={[
              { id: "2d", label: "2D" },
              {
                id: "3d",
                label: "3D",
                disabled: !can3d,
                title: can3d ? undefined : "This map has no 3D view",
              },
            ]}
          />
        </div>

        <div className="bg-muted/40 flex items-center gap-1 border-t p-1.5">
          {active.map ? (
            <Button asChild size="sm" variant="ghost" className="flex-1 justify-start">
              <Link href={`/pins/editor/${active.map.id}`}>
                <Pencil /> Edit this map
              </Link>
            </Button>
          ) : canCreate ? (
            <Button
              size="sm"
              variant="ghost"
              className="flex-1 justify-start"
              disabled={create.isPending}
              title="Default can't be changed: make your own map from it"
              onClick={() => create.mutate({ name: "My map", template: "wadzzo-3d", owner: "me" })}
            >
              {create.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Customize
              this map
            </Button>
          ) : (
            <span className="flex-1" />
          )}
          <Button asChild size="sm" variant="ghost">
            <Link href="/pins/editor">
              <Settings2 /> Manage maps
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** One map to pick: thumbnail, name, Live badge; unpublished maps can only be edited. */
function MapTile({
  map,
  name,
  thumb,
  on,
  onPick,
}: {
  map?: AvailableMap;
  name?: string;
  /** A picture for a tile without a map (Default). */
  thumb?: string | null;
  on: boolean;
  onPick: () => void;
}) {
  const label = map?.name ?? name ?? "";
  const draft = map ? !map.published : false;
  return (
    <div className="group relative min-w-0">
      <button
        type="button"
        role="radio"
        aria-checked={on}
        disabled={draft}
        onClick={onPick}
        title={draft ? "Not published yet: edit it to publish" : label}
        className="block w-full text-left disabled:cursor-not-allowed"
      >
        <span
          className={cn(
            "bg-muted relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border-2",
            on ? "border-primary" : "group-hover:border-foreground/30 border-transparent",
            draft && "opacity-50",
          )}
        >
          {(map?.thumbnailUrl ?? thumb) ? (
            // eslint-disable-next-line @next/next/no-img-element -- S3 thumbnail or Mapbox static image
            <img
              src={(map?.thumbnailUrl ?? thumb)!}
              alt=""
              loading="lazy"
              className="size-full object-cover"
            />
          ) : (
            <MapIcon className="text-muted-foreground size-5" />
          )}
          {on && (
            <span className="bg-primary text-primary-foreground absolute top-1 right-1 flex size-4 items-center justify-center rounded-full">
              <Check className="size-3" strokeWidth={3.5} />
            </span>
          )}
          {map?.isLive && (
            <span className="bg-primary text-primary-foreground absolute bottom-1 left-1 rounded-full px-1.5 text-[9px] leading-4 font-bold">
              Live
            </span>
          )}
          {draft && (
            <span className="bg-background/90 absolute bottom-1 left-1 rounded-full px-1.5 text-[9px] leading-4 font-semibold">
              Draft
            </span>
          )}
        </span>
        <span
          className={cn("mt-1 block truncate text-xs font-medium", !on && "text-muted-foreground")}
        >
          {label}
        </span>
      </button>
      {map && (
        <Link
          href={`/pins/editor/${map.id}`}
          aria-label={`Edit ${label}`}
          title="Edit"
          className="bg-background/90 absolute top-1 left-1 grid size-6 place-items-center rounded-md opacity-0 shadow-sm transition group-focus-within:opacity-100 group-hover:opacity-100"
        >
          <Pencil className="size-3" />
        </Link>
      )}
    </div>
  );
}
