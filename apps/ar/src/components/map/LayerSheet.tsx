"use client";

import { motion } from "framer-motion";
import { Eye, EyeOff, Layers, Map as MapIcon, MapPin } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { ArMapLayer } from "@wadzzo/ar-core/ar/types";
import { cn } from "@wadzzo/ui/lib/cn";
import { LayerIcon } from "@wadzzo/ui/patterns/layer-icon";

import { BrandAvatar } from "~/components/brand/BrandAvatar";
import { BottomSheet } from "~/components/ui/BottomSheet";
import { chipLabels, layersOn, useMapLayer, useMapLayers } from "~/lib/ar/layers";
import { setMapMode, useCan3d, useMapMode } from "~/lib/ar/theme";
import { usePinsQuery } from "~/lib/ar/usePins";

const noSubscribe = () => () => undefined;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const SECTION = "font-hud text-ar-faint text-[10px] font-semibold tracking-[0.2em] uppercase";

/**
 * The map rail's Layers button and its sheet (docs/layers): the layers with an eye each (several
 * at once). A layer with its own map design changes the map's look while it's on. The button's
 * badge counts the layers on.
 */
export function LayerSheetButton({ bare = false }: { bare?: boolean }) {
  const [open, setOpen] = useState(false);
  const on = layersOn(useMapLayer((s) => s.view));
  // Only in the browser (the portal needs the document; the server renders no sheet).
  const client = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  return (
    <>
      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        onClick={() => setOpen(true)}
        aria-label={on ? `Layers, ${on} on` : "Layers"}
        title="Layers"
        className={cn(
          "pointer-events-auto relative flex h-11 w-11 items-center justify-center transition-colors",
          on ? "text-ar-green-hot" : "text-ar-dim hover:text-ar-text",
          !bare && "ar-glass rounded-full",
        )}
      >
        <Layers size={18} strokeWidth={2.1} />
        {on > 0 && (
          <span
            aria-hidden
            className="bg-ar-green-hot font-hud absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-black"
          >
            {on}
          </span>
        )}
      </motion.button>
      {/* Into the phone screen, not here: a sheet fills its nearest positioned box, and the
          map rail (absolute, translated) would squeeze it into the button's capsule. */}
      {client &&
        createPortal(
          <LayerSheet open={open} onClose={() => setOpen(false)} />,
          document.querySelector("[data-ar-app-frame]") ?? document.body,
        )}
    </>
  );
}

export function LayerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  // The same queries as the map (shared cache): the layers, and the drops (for the regular
  // drops' count).
  const { layers, loaded } = useMapLayers();
  const { pins, isLoading: pinsLoading } = usePinsQuery();
  const regular = pins.filter((p) => !p.layer).length;

  return (
    <BottomSheet open={open} onClose={onClose} labelledBy="maps-layers-title">
      <div className="flex max-h-[calc(86dvh-2rem)] flex-col pt-1 pb-3">
        <div className="flex items-center gap-3 px-5">
          <h2 id="maps-layers-title" className="font-hud text-ar-text flex-1 text-[16px] font-bold">
            Layers
          </h2>
          <ViewSwitch />
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          aria-busy={!loaded || pinsLoading}
        >
          <MapLayers layers={layers} loading={!loaded || pinsLoading} regular={regular} />
        </div>
      </div>
    </BottomSheet>
  );
}

/** 2D / 3D, as in the map type sheet. */
function ViewSwitch() {
  const can3d = useCan3d();
  const chosen = useMapMode();
  const mode = can3d ? chosen : "2d";
  return (
    <div className="ar-bevel flex rounded-full p-0.5" role="radiogroup" aria-label="View">
      {(["2d", "3d"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          disabled={m === "3d" && !can3d}
          title={m === "3d" && !can3d ? "This map has no 3D view" : undefined}
          onClick={() => setMapMode(m)}
          className={cn(
            "font-hud h-7 w-10 rounded-full text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-35",
            mode === m ? "bg-ar-green-hot text-black" : "text-ar-dim",
          )}
        >
          {m.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/**
 * The layers: regular drops first, then brand layers; an eye on each. A map icon marks a layer
 * with its own map design: turning it on changes how the map looks (docs/layers, layer
 * designs). Skeleton rows while they load.
 */
function MapLayers({
  layers,
  loading,
  regular,
}: {
  layers: ArMapLayer[];
  loading: boolean;
  regular: number;
}) {
  const view = useMapLayer((s) => s.view);
  const { toggleRegular, toggleLayer, setAll } = useMapLayer.getState();
  const ids = layers.map((l) => l.id);
  const allOn = view.regular && ids.every((id) => view.layers.includes(id));
  const noneOn = !view.regular && !view.layers.length;
  const label = chipLabels(layers);
  return (
    <section className="mt-3 px-5" aria-label="Layers">
      <div className="flex h-7 items-center gap-2">
        <p className={cn(SECTION, "min-w-0 flex-1 truncate")}>Show on the map</p>
        {!loading && (
          <button
            type="button"
            onClick={() => setAll(!allOn, ids)}
            className="font-hud text-ar-green-hot -mr-2 shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold"
          >
            {allOn ? "Hide all" : "Show all"}
          </button>
        )}
      </div>

      {loading ? (
        <LayerRowsSkeleton />
      ) : (
        <>
          <ul className="border-ar-line divide-ar-line mt-2 divide-y overflow-hidden rounded-2xl border">
            <LayerRow
              on={view.regular}
              onToggle={toggleRegular}
              title="Regular drops"
              meta={[regular ? plural(regular, "drop") : "Drops not in any layer"]}
              badge={
                <span className="bg-ar-green/20 text-ar-green-hot flex size-9 shrink-0 items-center justify-center rounded-full">
                  <MapPin size={16} strokeWidth={2.2} />
                </span>
              }
            />
            {layers.map((l) => (
              <LayerRow
                key={l.id}
                on={view.layers.includes(l.id)}
                onToggle={() => toggleLayer(l.id)}
                title={label(l)}
                brand={l.brand}
                brandImage={l.brandImage}
                meta={[plural(l.pinCount, "drop")]}
                designed={Boolean(l.design)}
                badge={
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: l.color }}
                  >
                    <LayerIcon icon={l.icon} size={16} strokeWidth={2.4} />
                  </span>
                }
              />
            ))}
          </ul>

          {(layers.length === 0 || noneOn) && (
            <p className="text-ar-dim mt-2.5 text-[12px]">
              {noneOn
                ? "Everything is hidden, so the map shows no drops."
                : "No brand layers near you yet."}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * A layer: its icon, name, brand · drops, a map icon when it has its own map design, and the
 * eye that shows or hides it.
 */
function LayerRow({
  on,
  onToggle,
  title,
  brand,
  brandImage,
  meta,
  badge,
  designed = false,
}: {
  on: boolean;
  onToggle: () => void;
  title: string;
  brand?: string;
  brandImage?: string | null;
  meta: (string | null)[];
  badge: ReactNode;
  designed?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`${title}${designed ? " (changes the map's look)" : ""}: ${on ? "shown" : "hidden"}`}
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
      >
        <span className={cn("transition-opacity", !on && "opacity-45")}>{badge}</span>
        <span className={cn("min-w-0 flex-1 transition-opacity", !on && "opacity-60")}>
          <span className="text-ar-text flex min-w-0 items-center gap-1.5 text-[14px] font-semibold">
            <span className="truncate">{title}</span>
            {designed && (
              <MapIcon
                size={13}
                strokeWidth={2.2}
                className="text-ar-green-hot shrink-0"
                aria-label="Has its own map design"
              />
            )}
          </span>
          <span className="text-ar-faint mt-0.5 flex min-w-0 items-center gap-1 text-[11.5px]">
            {brand && (
              <>
                <BrandAvatar src={brandImage} className="mr-0.5 size-3.5 shrink-0 rounded-full" />
                <span className="text-ar-dim truncate">{brand}</span>
                <span aria-hidden>·</span>
              </>
            )}
            <span className="shrink-0">{meta.filter(Boolean).join(" · ")}</span>
          </span>
        </span>
        <span
          aria-hidden
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full transition-colors",
            on ? "bg-ar-green-hot text-black" : "border-ar-line-bright text-ar-faint border",
          )}
        >
          {on ? <Eye size={16} strokeWidth={2.3} /> : <EyeOff size={16} strokeWidth={2} />}
        </span>
      </button>
    </li>
  );
}

const bone = "animate-pulse rounded-md bg-ar-line";

/** Layer rows (icon, name, meta, eye) while the open map's layers load. */
function LayerRowsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading layers"
      className="border-ar-line divide-ar-line mt-2 divide-y rounded-2xl border"
    >
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2.5">
          <span className={cn(bone, "size-9 shrink-0 rounded-full")} />
          <span className="flex-1 space-y-1.5">
            <span className={cn(bone, "block h-3", i === 1 ? "w-20" : "w-28")} />
            <span className={cn(bone, "block h-2.5", i === 2 ? "w-24" : "w-16")} />
          </span>
          <span className={cn(bone, "size-8 shrink-0 rounded-full")} />
        </div>
      ))}
    </div>
  );
}
