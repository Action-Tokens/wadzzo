"use client";

import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Hexagon,
  Lock,
  MapPin,
  Spline,
  Trash2,
  Type,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";

import {
  countFeatures,
  MAP_LIMITS,
  newDrawLayer,
  type DrawFeature,
  type DrawLayer,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";

import { useEditorMap } from "../map-canvas";
import { useEditor } from "../state/editor-store";
import { featureBounds } from "./geometry";
import { readDrawingFile } from "./import";

/** A new, empty drawing layer on top, selected. */
export function addDrawLayer() {
  const { doc, apply, select } = useEditor.getState();
  if (!doc) return;
  if (doc.drawings.length >= MAP_LIMITS.drawLayers)
    return void toast.error(`A map can have up to ${MAP_LIMITS.drawLayers} drawing layers.`);
  const layer = newDrawLayer(doc);
  apply((d) => {
    d.drawings.push(layer);
  });
  select({ kind: "drawLayer", id: layer.id });
}

/** Imports a GeoJSON / KML / GPX file into the active drawing layer (or a new one). */
export async function importDrawings(f: File | undefined) {
  if (!f) return;
  const { doc, apply, select, drawLayerId: activeId } = useEditor.getState();
  if (!doc) return;
  const room = MAP_LIMITS.featuresPerMap - countFeatures(doc);
  if (room <= 0) return void toast.error("This map already has as many drawings as it can hold.");
  try {
    const { features, skipped } = await readDrawingFile(f, room);
    if (!features.length) return void toast.error("Nothing in that file could be drawn.");
    const target = doc.drawings.find((l) => l.id === activeId && !l.locked);
    const layer =
      target ?? newDrawLayer(doc, f.name.replace(/\.[^.]+$/, "").slice(0, 80) || undefined);
    apply((d) => {
      const existing = d.drawings.find((l) => l.id === layer.id);
      if (existing) existing.features.push(...(features as never[]));
      else d.drawings.push({ ...layer, features });
    });
    select({ kind: "drawLayer", id: layer.id });
    toast.success(
      `Imported ${features.length} drawing${features.length === 1 ? "" : "s"}` +
        (skipped ? ` (${skipped} skipped)` : ""),
    );
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Couldn't read that file.");
  }
}

export const DRAWING_FILE_TYPES =
  ".geojson,.json,.kml,.gpx,application/geo+json,application/vnd.google-earth.kml+xml,application/gpx+xml";

export function DrawLayerRow({
  layer,
  active,
  first,
  last,
}: {
  layer: DrawLayer;
  active: boolean;
  first: boolean;
  last: boolean;
}) {
  const apply = useEditor((s) => s.apply);
  const select = useEditor((s) => s.select);
  const selection = useEditor((s) => s.selection);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const edit = (recipe: (l: DrawLayer) => void, key?: string) =>
    apply(
      (d) => {
        const l = d.drawings.find((x) => x.id === layer.id);
        if (l) recipe(l);
      },
      key ? { coalesceKey: `draw:${layer.id}:${key}` } : undefined,
    );
  // The list is shown top first; "up" moves towards the end of the array (drawn later, on top).
  const move = (dir: 1 | -1) =>
    apply((d) => {
      const i = d.drawings.findIndex((x) => x.id === layer.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.drawings.length) return;
      const [l] = d.drawings.splice(i, 1);
      if (l) d.drawings.splice(j, 0, l);
    });

  return (
    <li
      className={cn(
        "rounded-xl border",
        active ? "border-primary bg-primary/5" : "border-transparent",
      )}
    >
      <div className="group flex items-center gap-1 p-1.5">
        <IconButton
          label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
          onClick={() => edit((l) => void (l.visible = !l.visible))}
        >
          {layer.visible ? <Eye /> : <EyeOff className="opacity-50" />}
        </IconButton>
        {renaming ? (
          <input
            autoFocus
            defaultValue={layer.name}
            maxLength={80}
            aria-label="Layer name"
            className="bg-surface-2 h-7 min-w-0 flex-1 rounded px-1.5 text-sm"
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== layer.name) edit((l) => void (l.name = name));
              setRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left text-sm font-medium"
            onClick={() => select({ kind: "drawLayer", id: layer.id })}
            onDoubleClick={() => setRenaming(true)}
            title="Double-click to rename"
          >
            {layer.name}
            <span className="text-muted-foreground ml-1.5 text-xs font-normal">
              {layer.features.length}
            </span>
          </button>
        )}
        <div className="flex opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
          <IconButton label="Move up" onClick={() => move(1)} disabled={first}>
            <ChevronUp />
          </IconButton>
          <IconButton label="Move down" onClick={() => move(-1)} disabled={last}>
            <ChevronDown />
          </IconButton>
          <IconButton label={`Delete ${layer.name}`} onClick={() => setDeleting(true)}>
            <Trash2 />
          </IconButton>
        </div>
        <IconButton
          label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
          onClick={() => edit((l) => void (l.locked = !l.locked))}
        >
          {layer.locked ? <Lock /> : <Unlock className="opacity-40" />}
        </IconButton>
      </div>
      {active && layer.features.length > 0 && (
        <ul className="max-h-64 overflow-y-auto border-t px-1.5 py-1">
          {layer.features.map((f) => (
            <FeatureRow
              key={f.properties.id}
              layer={layer}
              feature={f}
              selected={selection.kind === "feature" && selection.featureId === f.properties.id}
            />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        destructive
        title={`Delete ${layer.name}?`}
        description={`Its ${layer.features.length} drawing${layer.features.length === 1 ? "" : "s"} go too. You can undo this.`}
        confirmLabel="Delete"
        onConfirm={() => {
          apply((d) => {
            d.drawings = d.drawings.filter((x) => x.id !== layer.id);
          });
          select({ kind: null });
          setDeleting(false);
        }}
      />
    </li>
  );
}

const GEOMETRY_NAMES: Record<string, string> = {
  Point: "Point",
  MultiPoint: "Points",
  LineString: "Line",
  MultiLineString: "Lines",
  Polygon: "Area",
  MultiPolygon: "Areas",
};

function FeatureRow({
  layer,
  feature,
  selected,
}: {
  layer: DrawLayer;
  feature: DrawFeature;
  selected: boolean;
}) {
  const map = useEditorMap();
  const select = useEditor((s) => s.select);
  const setTool = useEditor((s) => s.setTool);
  const t = feature.geometry.type;
  const Icon =
    feature.properties.kind === "text"
      ? Type
      : t.includes("Polygon")
        ? Hexagon
        : t.includes("Line")
          ? Spline
          : MapPin;
  const name =
    feature.properties.label ||
    (feature.properties.kind === "text"
      ? "Empty text"
      : `Untitled ${(GEOMETRY_NAMES[t] ?? "shape").toLowerCase()}`);
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          setTool("select");
          select({ kind: "feature", id: layer.id, featureId: feature.properties.id });
          const b = featureBounds(feature.geometry);
          if (map && b)
            map.fitBounds(b, { padding: 120, maxZoom: Math.max(map.getZoom(), 16), duration: 600 });
        }}
        className={cn(
          "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs",
          selected ? "bg-primary text-primary-foreground" : "hover:bg-surface-2",
        )}
      >
        <Icon className="size-3.5 shrink-0" />
        <span className={cn("truncate", !feature.properties.label && "italic opacity-70")}>
          {name}
        </span>
      </button>
    </li>
  );
}

function IconButton({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="hover:bg-surface-2 grid size-7 shrink-0 place-items-center rounded-md disabled:opacity-25 [&_svg]:size-3.5"
    >
      {children}
    </button>
  );
}
