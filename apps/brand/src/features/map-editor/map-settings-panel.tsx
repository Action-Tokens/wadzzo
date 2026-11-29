"use client";

import { Crosshair, Loader2 } from "lucide-react";
import type mapboxgl from "mapbox-gl";
import { useState } from "react";
import toast from "react-hot-toast";

import { Label } from "@wadzzo/ui/components/label";
import { Switch } from "@wadzzo/ui/components/switch";
import { Button } from "@wadzzo/ui/poster/button";
import { Input, Textarea } from "@wadzzo/ui/poster/fields";

import { api } from "~/utils/api";

import type { EditorMap } from "./editor";
import { PanelSection } from "./ui/panel";
import { useEditor } from "./state/editor-store";

const round = (n: number, d = 5) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Map settings (docs/map-editor §8.3), shown when nothing is selected: name, description,
 * listed in the fan app, and the opening view.
 */
export function MapSettingsPanel({
  map,
  mapInstance,
}: {
  map: EditorMap;
  mapInstance: mapboxgl.Map | null;
}) {
  const utils = api.useUtils();
  const view = useEditor((s) => s.doc?.view);
  const [name, setName] = useState(map.name);
  const [description, setDescription] = useState(map.description ?? "");
  const rename = api.maps.custom.rename.useMutation({
    onSuccess: async () => {
      await utils.maps.custom.get.invalidate({ id: map.id });
      await utils.maps.custom.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const saveDetails = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setName(map.name);
      return;
    }
    if (trimmed === map.name && description.trim() === (map.description ?? "")) return;
    rename.mutate({ id: map.id, name: trimmed, description: description.trim() || null });
  };

  const useCurrentView = () => {
    if (!mapInstance) return;
    const c = mapInstance.getCenter();
    useEditor.getState().apply((d) => {
      d.view = {
        center: [round(c.lng), round(c.lat)],
        zoom: round(mapInstance.getZoom(), 2),
        pitch: round(mapInstance.getPitch(), 1),
        bearing: round(mapInstance.getBearing(), 1),
      };
    });
  };

  return (
    <div className="divide-y">
      <PanelSection title="Map">
        <div className="space-y-1.5">
          <Label htmlFor="map-name">Name</Label>
          <Input
            id="map-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveDetails}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="map-desc">Description</Label>
          <Textarea
            id="map-desc"
            value={description}
            maxLength={500}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={saveDetails}
          />
        </div>
        {map.creatorId && (
          <label className="flex items-start justify-between gap-3 text-sm">
            <span>
              <span className="block font-medium">Listed</span>
              <span className="text-muted-foreground text-xs">
                Fans can pick it in the app&apos;s map switcher once it&apos;s published.
              </span>
            </span>
            <Switch
              checked={map.listed}
              disabled={rename.isPending}
              onCheckedChange={(listed) => rename.mutate({ id: map.id, listed })}
            />
          </label>
        )}
        {rename.isPending && (
          <p className="text-muted-foreground flex items-center gap-1 text-xs">
            <Loader2 className="size-3 animate-spin" /> Saving…
          </p>
        )}
      </PanelSection>

      <PanelSection title="Opening view">
        <p className="text-muted-foreground text-xs">
          Where the map opens. Viewers who switch maps keep their own position.
        </p>
        {view ? (
          <p className="font-mono text-xs">
            {view.center[1].toFixed(4)}, {view.center[0].toFixed(4)} · z{view.zoom} · {view.pitch}°
          </p>
        ) : (
          <p className="text-xs">Not set (viewers keep where they are).</p>
        )}
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={useCurrentView} disabled={!mapInstance}>
            <Crosshair /> Use current view
          </Button>
          {view && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                useEditor.getState().apply((d) => {
                  delete d.view;
                })
              }
            >
              Clear
            </Button>
          )}
        </div>
        {view && mapInstance && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => mapInstance.flyTo({ ...view, center: view.center })}
          >
            Go there
          </Button>
        )}
      </PanelSection>

      <PanelSection title="Thumbnail">
        <p className="text-muted-foreground text-xs">
          Taken from the current view each time you publish.
        </p>
        {map.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- our own S3 thumbnail
          <img
            src={map.thumbnailUrl}
            alt=""
            className="aspect-[8/5] w-full rounded-lg border object-cover"
          />
        )}
      </PanelSection>
    </div>
  );
}
