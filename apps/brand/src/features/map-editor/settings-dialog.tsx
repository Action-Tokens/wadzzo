"use client";

import type mapboxgl from "mapbox-gl";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@wadzzo/ui/poster/dialog";

import type { EditorMap } from "./editor";
import { MapSettingsPanel } from "./map-settings-panel";

/** Settings (top bar): the map's name, description, listing, opening view and thumbnail. */
export function SettingsDialog({
  map,
  mapInstance,
  open,
  onOpenChange,
}: {
  map: EditorMap;
  mapInstance: mapboxgl.Map | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto p-0 sm:max-w-md">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle>Map settings</DialogTitle>
        </DialogHeader>
        <MapSettingsPanel map={map} mapInstance={mapInstance} />
      </DialogContent>
    </Dialog>
  );
}
