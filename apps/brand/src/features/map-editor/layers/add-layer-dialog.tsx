"use client";

import { useState } from "react";
import toast from "react-hot-toast";

import {
  addLayer,
  hasImports,
  THEMES,
  uniqueLayerId,
  type Slot,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { Label } from "@wadzzo/ui/components/label";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { Input } from "@wadzzo/ui/poster/fields";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";

import { useEditor } from "../state/editor-store";
import { LAYER_TYPE_ICON, LAYER_TYPE_LABEL } from "./layer-icons";

export type SourceType =
  "vector" | "geojson" | "raster" | "raster-dem" | "image" | "video" | "none";

/** The layer types each kind of source can draw. */
export const TYPES_FOR: Record<SourceType, string[]> = {
  vector: ["fill", "line", "symbol", "circle", "fill-extrusion", "heatmap"],
  geojson: ["fill", "line", "symbol", "circle", "fill-extrusion", "heatmap"],
  raster: ["raster"],
  image: ["raster"],
  video: ["raster"],
  "raster-dem": ["hillshade"],
  none: ["background"],
};

/** Paint that makes a new layer visible straight away. */
const STARTER_PAINT: Record<string, Record<string, unknown>> = {
  fill: { "fill-color": "#22c55e", "fill-opacity": 0.4 },
  line: { "line-color": "#16a34a", "line-width": 2 },
  circle: { "circle-color": "#16a34a", "circle-radius": 5 },
  symbol: {},
  "fill-extrusion": { "fill-extrusion-color": "#a3a3a3", "fill-extrusion-height": 20 },
  heatmap: {},
  raster: {},
  hillshade: {},
  background: { "background-color": "#f5f5f4" },
};

function ownSources(style: StyleSpecification) {
  return Object.entries(style.sources)
    .filter(([id]) => !id.startsWith("wz-draw-"))
    .map(([id, s]) => ({ id, type: s.type as SourceType }));
}

/**
 * "+ › Style layer" (Studio's new layer): a name, the data it draws (a source, and the layer in
 * it for vector tiles) and its type. Added to light and dark, above the selected layer, or at
 * the top of the middle slot on Standard maps.
 */
export function AddLayerDialog({
  open,
  onOpenChange,
  aboveId,
  initialSource,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  aboveId?: string;
  /** Start with this source picked (from a source's panel). */
  initialSource?: string;
}) {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const sources = style ? ownSources(style) : [];
  const [name, setName] = useState("");
  const [sourceId, setSourceId] = useState<string>(initialSource ?? "");
  const [sourceLayer, setSourceLayer] = useState("");
  const [type, setType] = useState("");
  const source = sources.find((s) => s.id === sourceId);
  const sourceType: SourceType = sourceId === "__none" ? "none" : (source?.type ?? "none");
  const types = TYPES_FOR[sourceType] ?? [];
  const pickedType = types.includes(type) ? type : (types[0] ?? "");
  const needsLayer = sourceType === "vector";
  const ready = Boolean(sourceId) && Boolean(pickedType) && (!needsLayer || sourceLayer.trim());

  const create = () => {
    const { doc, apply, select } = useEditor.getState();
    if (!doc || !ready) return;
    const id = uniqueLayerId(
      THEMES.map((t) => doc.styles[t]),
      name || `${pickedType}-layer`,
    );
    apply((d) => {
      for (const t of THEMES) {
        const st = d.styles[t] as StyleSpecification;
        const slot: Slot | undefined = hasImports(st) ? "middle" : undefined;
        addLayer(
          st,
          {
            id,
            type: pickedType,
            ...(sourceType === "none" ? {} : { source: sourceId }),
            ...(needsLayer ? { "source-layer": sourceLayer.trim() } : {}),
            ...(slot && !aboveId ? { slot } : {}),
            paint: STARTER_PAINT[pickedType] ?? {},
          } as never,
          aboveId,
        );
      }
    });
    select({ kind: "layer", id });
    toast.success(`Added ${id}`);
    onOpenChange(false);
    setName("");
    setSourceLayer("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New layer</DialogTitle>
          <DialogDescription>
            Draws data from one of this map&apos;s sources, in light and dark.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="nl-name">Name</Label>
            <Input
              id="nl-name"
              value={name}
              placeholder="e.g. parks-outline"
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nl-source">Data</Label>
            <Select value={sourceId} onValueChange={setSourceId}>
              <SelectTrigger id="nl-source" className="w-full">
                <SelectValue placeholder="Pick a source" />
              </SelectTrigger>
              <SelectContent>
                {sources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.id} <span className="text-muted-foreground">· {s.type}</span>
                  </SelectItem>
                ))}
                <SelectItem value="__none">No data (a background colour)</SelectItem>
              </SelectContent>
            </Select>
            {sources.length === 0 && (
              <p className="text-muted-foreground text-xs">
                This map has no data sources of its own yet; add one under Data.
              </p>
            )}
          </div>
          {needsLayer && (
            <div className="space-y-1.5">
              <Label htmlFor="nl-sl">Layer in the tiles</Label>
              <Input
                id="nl-sl"
                value={sourceLayer}
                placeholder="e.g. road, water, building"
                onChange={(e) => setSourceLayer(e.target.value)}
              />
            </div>
          )}
          {types.length > 1 && (
            <div className="space-y-1.5">
              <Label>Type</Label>
              <div className="grid grid-cols-3 gap-2">
                {types.map((t) => {
                  const Icon = LAYER_TYPE_ICON[t] ?? LAYER_TYPE_ICON.fill!;
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={pickedType === t}
                      onClick={() => setType(t)}
                      className={
                        pickedType === t
                          ? "border-primary bg-primary/10 flex items-center gap-1.5 rounded-lg border-2 px-2 py-1.5 text-xs font-semibold"
                          : "hover:border-foreground/30 flex items-center gap-1.5 rounded-lg border-2 px-2 py-1.5 text-xs"
                      }
                    >
                      <Icon className="size-3.5" /> {LAYER_TYPE_LABEL[t] ?? t}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={create} disabled={!ready}>
            Add layer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
