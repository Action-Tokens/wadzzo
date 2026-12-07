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
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import toast from "react-hot-toast";

import { Sheet, SheetContent, SheetTitle } from "@wadzzo/ui/components/sheet";
import { Skeleton } from "@wadzzo/ui/components/skeleton";
import { cn } from "@wadzzo/ui/lib/cn";
import { LayerBadge } from "@wadzzo/ui/patterns/layer-icon";
import { Segmented } from "@wadzzo/ui/patterns/segmented";
import { Button } from "@wadzzo/ui/poster/button";

import { setMapMode, useMapMode, useShownMap3d } from "~/components/map-kit/map-mode";
import { LayerDialog } from "~/features/pins/layers/layer-dialog";
import { designButtonText } from "~/features/pins/layers/layer-dialog-text";
import {
  REGULAR,
  useBrandLayers,
  useSelectedLayer,
  type BrandLayer,
} from "~/features/pins/layers/selected-layer";
import { api } from "~/utils/api";

/**
 * The Layers panel on `/pins` (docs/superpowers/specs/2026-12-07-layers-own-map-designs-design.md):
 * one list of the brand's layers, then Regular pins. Pick a layer to work in (new drops go there);
 * its eye shows or hides it. A layer may have its own map design: turning the layer on loads it
 * (the last designed layer turned on gives the map its look). Regular pins' design is the base
 * look, shown when no designed layer is on.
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

/** Names the picked layer ("Hospitals +2"), or "Layers" when no layer is selected, and opens or folds the panel. */
export function MapsLayersButton({
  creatorId,
  open,
  onToggle,
  className,
}: {
  creatorId?: string;
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const selected = useSelectedLayer((s) => s.id);
  const order = useSelectedLayer((s) => s.order);
  const list = useBrandLayers(creatorId);
  const layer = (list.data ?? []).find((l) => l.id === selected) ?? null;
  const label = layer?.name ?? "Layers";
  const alsoOn = order.filter((k) => k !== (selected ?? REGULAR)).length;
  return (
    <Button
      type="button"
      variant="outline"
      aria-expanded={open}
      aria-label={layer ? `Layers: ${layer.name}` : "Layers"}
      onClick={onToggle}
      className={cn(className, layer && "border-2")}
      style={layer ? { borderColor: layer.color } : undefined}
    >
      {list.isLoading ? (
        <Loader2 className="animate-spin" />
      ) : layer ? (
        <LayerBadge icon={layer.icon} color={layer.color} size={20} />
      ) : (
        <Layers />
      )}
      <span className="hidden max-w-48 truncate sm:inline">{label}</span>
      {alsoOn > 0 && (
        <span
          className="bg-primary text-primary-foreground rounded-full px-1.5 text-[10px] leading-4 font-semibold"
          aria-label={`and ${alsoOn} more on`}
        >
          +{alsoOn}
        </span>
      )}
      <ChevronDown className={cn("opacity-60 transition-transform", open && "rotate-180")} />
    </Button>
  );
}

/* ---------------------------------------------------------------------------------------- */
/* The panel                                                                                  */

type Props = {
  /** An admin acting for a brand (Admin › All maps): that brand's layers. */
  creatorId?: string;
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
        aria-label="Layers"
        className="bg-card pointer-events-auto flex max-h-full w-80 flex-col overflow-hidden rounded-xl border shadow-lg"
      >
        <PanelBody {...props} />
      </aside>
    ) : null;
  return (
    <Sheet open={open} onOpenChange={(o) => !o && props.onClose()}>
      <SheetContent side="bottom" className="max-h-[80dvh] gap-0 rounded-t-2xl p-0">
        <SheetTitle className="sr-only">Layers</SheetTitle>
        <PanelBody {...props} />
      </SheetContent>
    </Sheet>
  );
}

type Design = BrandLayer["design"];

function PanelBody({ creatorId, counts, onClose }: Props) {
  const list = useBrandLayers(creatorId);
  const layers = list.data ?? [];
  const base = api.maps.layer.base.useQuery(creatorId ? { creatorId } : undefined, {
    staleTime: 60_000,
  });
  const selected = useSelectedLayer((s) => s.id);
  const selectLayer = useSelectedLayer((s) => s.set);
  const shown = useSelectedLayer((s) => s.shown);
  const toggleShown = useSelectedLayer((s) => s.toggleShown);
  const pickedHidden = useSelectedLayer((s) => s.pickedHidden);
  const togglePickedHidden = useSelectedLayer((s) => s.togglePickedHidden);
  // undefined: no dialog; null: New layer; a layer: editing it.
  const [dialog, setDialog] = useState<BrandLayer | null | undefined>(undefined);
  const mode = useMapMode();
  const can3d = useShownMap3d();
  const router = useRouter();
  const create = api.maps.custom.create.useMutation({
    onSuccess: (m) => router.push(`/pins/editor/${m.id}`),
    onError: (e) => toast.error(e.message),
  });
  const owner = creatorId ? { creatorId } : ("me" as const);
  /** Makes a design (a layer's, or the base look) and opens it in the editor. */
  const design = (name: string, target: { layerId: string } | { base: true }) =>
    create.mutate({ name, template: "wadzzo-3d", owner, for: target });

  /** A layer's drops (REGULAR: no layer): what the map has loaded, else the server's count. */
  const countOf = (key: string): DropCount => {
    const loaded = counts?.get(key);
    if (loaded) return loaded;
    if (counts) return { pins: 0, hotspots: 0 };
    const l = layers.find((x) => x.id === key);
    return l ? { pins: l.pins, hotspots: l.hotspots } : { pins: 0, hotspots: 0 };
  };

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b pr-1.5 pl-3">
        <Layers className="text-muted-foreground size-4" />
        <h2 className="ml-1 min-w-0 flex-1 truncate text-sm font-semibold">Layers</h2>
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
        Pick a layer to work in: new drops go there. Turn on{" "}
        <Eye className="inline size-3" aria-hidden /> to see a layer. A layer with a{" "}
        <MapIcon className="inline size-3" aria-hidden /> map design changes how the map looks.
      </p>

      {list.isLoading ? (
        <PanelSkeleton />
      ) : (
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
          {layers.map((l) => (
            <LayerRow
              key={l.id}
              name={l.name}
              detail={countLine(countOf(l.id)) || "Empty"}
              badge={<LayerBadge icon={l.icon} color={l.color} size={22} />}
              picked={selected === l.id}
              eye={eyeFor(l.id, l.name)}
              design={
                <DesignButton
                  design={l.design}
                  name={l.name}
                  busy={create.isPending}
                  onCreate={() => design(l.name, { layerId: l.id })}
                />
              }
              onPick={() => selectLayer(l.id)}
              onEdit={() => setDialog(l)}
            />
          ))}
          <LayerRow
            name="Regular pins"
            detail={countLine(countOf(REGULAR)) || "Pins in no layer"}
            badge={
              <span className="bg-muted flex size-[22px] shrink-0 items-center justify-center rounded-full">
                <Layers className="size-3" />
              </span>
            }
            picked={selected === null}
            eye={eyeFor(REGULAR, "your regular pins")}
            design={
              base.isLoading ? null : (
                <DesignButton
                  design={base.data ?? null}
                  name="Regular pins"
                  base
                  busy={create.isPending}
                  onCreate={() => design("Base look", { base: true })}
                />
              )
            }
            onPick={() => selectLayer(null)}
          />
          {list.isError && (
            <li className="text-destructive px-2 py-1 text-xs">Couldn&apos;t load your layers.</li>
          )}
        </ul>
      )}

      <div className="shrink-0 border-t p-2.5">
        <Button size="sm" className="w-full" onClick={() => setDialog(null)}>
          <Plus /> New layer
        </Button>
      </div>

      {dialog !== undefined && (
        <LayerDialog
          key={dialog?.id ?? "new"}
          creatorId={creatorId}
          // The latest copy, so the dialog follows changes made while it's open (its design
          // added or removed); its fields keep what's being typed.
          layer={dialog ? (layers.find((l) => l.id === dialog.id) ?? dialog) : undefined}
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
   * The eye: show or hide this layer's drops (and its design). The picked layer (Regular pins
   * included) is shown unless its eye is switched off; new drops still go in it.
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

/** A layer's map design: add one, or open it (published, or still a draft). */
function DesignButton({
  design,
  name,
  base = false,
  busy,
  onCreate,
}: {
  design: Design;
  name: string;
  base?: boolean;
  busy: boolean;
  onCreate: () => void;
}) {
  const text = designButtonText({ name, design, base });
  if (!design)
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        className="text-muted-foreground h-7 shrink-0 px-2 text-[11px]"
        title={text.ariaLabel}
        aria-label={text.ariaLabel}
        onClick={onCreate}
      >
        <Plus className="size-3" /> {text.label}
      </Button>
    );
  return (
    <Button
      asChild
      size="sm"
      variant="ghost"
      className={cn(
        "h-7 shrink-0 px-2 text-[11px]",
        design.published ? "text-primary" : "text-amber-600 dark:text-amber-400",
      )}
    >
      <Link href={`/pins/editor/${design.id}`} title={text.ariaLabel} aria-label={text.ariaLabel}>
        <MapIcon className="size-3" /> {text.label}
      </Link>
    </Button>
  );
}

/** One layer: its eye, pick it, its design, and Edit. */
function LayerRow({
  name,
  detail,
  badge,
  picked,
  eye,
  design,
  onPick,
  onEdit,
}: {
  name: string;
  detail: string;
  badge: React.ReactNode;
  picked: boolean;
  eye: React.ReactNode;
  design: React.ReactNode;
  onPick: () => void;
  onEdit?: () => void;
}) {
  return (
    <li className="flex items-center gap-0.5">
      {eye}
      <button
        type="button"
        role="radio"
        aria-checked={picked}
        onClick={onPick}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left",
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
      </button>
      {design}
      {onEdit ? (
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
      ) : (
        <span className="w-8 shrink-0" />
      )}
    </li>
  );
}

/** While the layers load: a few rows. */
function PanelSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading layers"
      className="min-h-0 flex-1 space-y-1.5 overflow-hidden p-3"
    >
      {[0, 1, 2, 3].map((i) => (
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
  );
}
