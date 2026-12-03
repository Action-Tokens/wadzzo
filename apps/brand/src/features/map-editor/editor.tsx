"use client";

import type mapboxgl from "mapbox-gl";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";

import type { RouterOutputs } from "~/utils/api";

import { CompareView } from "./compare-view";
import { ConflictDialog } from "./conflict-dialog";
import { DrawToolbar } from "./draw/draw-toolbar";
import { useDrawing, useEditableLayer } from "./draw/use-drawing";
import { AiPanel } from "./ai/ai-panel";
import { HelpDialog } from "./help-dialog";
import { EditorTour } from "./tour";
import { StyleJsonDialog } from "./style-json-dialog";
import { LeftPanel } from "./left-panel";
import { EditorMapProvider, MapCanvas } from "./map-canvas";
import { InspectOverlay } from "./debug/view-tools";
import { MapControls } from "./map-controls";
import { PropertiesPanel } from "./properties-panel";
import { PublishDialog } from "./publish-dialog";
import { SettingsDialog } from "./settings-dialog";
import { useAutosave } from "./state/autosave";
import { isDirty, useEditor } from "./state/editor-store";
import { useLiveValidation, useShortcuts } from "./state/shortcuts";
import { TopBar } from "./top-bar";
import { VersionsSheet } from "./versions-sheet";

export type EditorMap = RouterOutputs["maps"]["custom"]["get"];

const WIDE = "(min-width: 1024px)";
const NO_LAYERS: readonly string[] = [];
function useWideScreen() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/**
 * The full-screen map editor, laid out like Mapbox Studio (docs/map-editor §8.2): a dark top bar,
 * the sidebar (layers, the imported basemap, zoom and position), the properties panel beside it
 * for whatever is selected, and the map with search / zoom / compass at the top right. Below
 * 1024 px it's a read-only preview with Publish.
 */
export function Editor({ map }: { map: EditorMap }) {
  const router = useRouter();
  const wide = useWideScreen();
  const { saveNow } = useAutosave();
  const [panels, setPanels] = useState({ left: true, right: true });
  const [publish, setPublish] = useState<{ open: boolean; setLive: boolean }>({
    open: false,
    setLive: false,
  });
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [compare, setCompare] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [mapInstance, setMapInstance] = useState<mapboxgl.Map | null>(null);
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);

  const exit = () => {
    const s = useEditor.getState();
    if (isDirty(s) || s.saveState === "saving") setConfirmExit(true);
    else router.push("/pins/editor");
  };

  const drawing = useDrawing(mapInstance);
  const editing = useEditableLayer()?.id;

  useLiveValidation();
  useShortcuts({
    saveNow: () => void saveNow(),
    togglePanel: (side) => setPanels((p) => ({ ...p, [side]: !p[side] })),
    deleteSelection: drawing.deleteSelection,
    duplicateSelection: drawing.duplicateSelection,
    showHelp: () => setHelpOpen(true),
  });

  const openPublish = (setLive: boolean) => setPublish({ open: true, setLive });

  return (
    <div className="bg-background text-foreground flex h-dvh w-dvw flex-col overflow-hidden">
      <TopBar
        map={map}
        compact={!wide}
        compare={compare}
        errorsOpen={errorsOpen}
        onErrorsOpen={setErrorsOpen}
        onSettings={() => setSettingsOpen(true)}
        onHelp={() => setHelpOpen(true)}
        onStyleJson={() => setJsonOpen(true)}
        aiOpen={aiOpen}
        onAskAi={() => setAiOpen((o) => !o)}
        onCompare={() => setCompare((c) => !c)}
        onExit={exit}
        onPublish={openPublish}
        onVersions={() => setVersionsOpen(true)}
      />
      <EditorMapProvider value={mapInstance}>
        <div className="flex min-h-0 flex-1">
          {wide && panels.left && <LeftPanel template={map.template} mapInstance={mapInstance} />}
          {wide && panels.right && <PropertiesPanel template={map.template} drawing={drawing} />}
          <div className="relative min-w-0 flex-1">
            <MapCanvas onMap={setMapInstance} skipDrawLayers={editing ? [editing] : NO_LAYERS}>
              {wide && !compare && <DrawToolbar api={drawing} />}
              {mapInstance && !compare && <MapControls map={mapInstance} />}
              {mapInstance && !compare && <InspectOverlay map={mapInstance} />}
              {!wide && (
                <div className="bg-card/95 absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-xl border px-3 py-2 text-xs shadow">
                  Use a bigger screen (1024 px or wider) to edit this map.
                </div>
              )}
            </MapCanvas>
            {compare && mapInstance && <CompareView map={map} draftMap={mapInstance} />}
          </div>
          {/* Kept mounted while closed, so a running request carries on. */}
          {wide && (
            <div className={aiOpen ? "flex" : "hidden"}>
              <AiPanel
                mapId={map.id}
                mapInstance={mapInstance}
                open={aiOpen}
                saveNow={saveNow}
                onClose={() => setAiOpen(false)}
              />
            </div>
          )}
        </div>
      </EditorMapProvider>
      <SettingsDialog
        map={map}
        mapInstance={mapInstance}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      {wide && <EditorTour />}
      <StyleJsonDialog open={jsonOpen} onOpenChange={setJsonOpen} name={map.name} />

      <PublishDialog
        map={map}
        mapInstance={mapInstance}
        open={publish.open}
        defaultSetLive={publish.setLive}
        saveNow={saveNow}
        onOpenChange={(open) => setPublish((p) => ({ ...p, open }))}
        onErrors={() => setErrorsOpen(true)}
      />
      <VersionsSheet map={map} open={versionsOpen} onOpenChange={setVersionsOpen} />
      <ConflictDialog mapId={map.id} saveNow={saveNow} />
      <ConfirmDialog
        open={confirmExit}
        onOpenChange={setConfirmExit}
        title="Leave the editor?"
        description="Some changes haven't been saved yet. They're kept on this device and come back next time you open the map."
        confirmLabel="Leave"
        onConfirm={() => router.push("/pins/editor")}
      />
    </div>
  );
}
