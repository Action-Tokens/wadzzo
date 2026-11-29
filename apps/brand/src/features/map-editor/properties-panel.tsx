"use client";

import { Database, Globe2, Pencil, X } from "lucide-react";
import type { ReactNode } from "react";

import { componentKeys, STANDARD_COMPONENTS, templateById } from "@wadzzo/map-style";

import { DrawLayerPanel, FeaturePanel } from "./draw/draw-props-panel";
import type { DrawingApi } from "./draw/use-drawing";
import { LayerPanel } from "./layer/layer-panel";
import { importName } from "./left-panel";
import { SelectionPanel } from "./selection-panel";
import { SourcePanel } from "./sources/sources-panel";
import { COMPONENT_ICON } from "./layers/layer-icons";
import { StandardForm, StylePanel, useImportSchema } from "./simple/style-panel";
import { useEditor } from "./state/editor-store";

function Header({ icon, title }: { icon: ReactNode; title: string }) {
  const select = useEditor((s) => s.select);
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
      <span className="text-muted-foreground">{icon}</span>
      <h2 className="min-w-0 flex-1 truncate text-sm font-bold">{title}</h2>
      <button
        type="button"
        aria-label="Close"
        onClick={() => select({ kind: null })}
        className="hover:bg-foreground/5 grid size-7 place-items-center rounded-md"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

/** One part of the basemap (Land & water, Road network…): its options as Studio shows them. */
function ComponentPanel({ importId, id }: { importId: string; id: string }) {
  const config = useEditor(
    (s) => s.doc?.styles[s.theme].imports?.find((i) => i.id === importId)?.config,
  );
  const schema = useImportSchema(importId);
  const component = STANDARD_COMPONENTS.find((c) => c.id === id);
  if (!component) return null;
  const Icon = COMPONENT_ICON[component.icon];
  return (
    <aside
      aria-label="Properties"
      className="bg-card flex w-80 shrink-0 flex-col border-r shadow-[4px_0_12px_-8px_rgb(0_0_0/0.25)]"
    >
      <Header icon={<Icon className="size-4" />} title={component.title} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <StandardForm
          importId={importId}
          config={config ?? {}}
          only={schema ? componentKeys(component, schema) : component.keys}
        />
      </div>
    </aside>
  );
}

/**
 * The properties panel (Mapbox Studio layout): opens beside the sidebar for what's selected
 * (the basemap's options, a drawing layer, one drawing, a style layer); closed when nothing is.
 */
export function PropertiesPanel({ template, drawing }: { template: string; drawing: DrawingApi }) {
  const selection = useEditor((s) => s.selection);
  const imports = useEditor((s) => s.doc?.styles[s.theme].imports);
  const layer = useEditor((s) => {
    const sel = s.selection;
    return sel.kind === "drawLayer" || sel.kind === "feature"
      ? s.doc?.drawings.find((l) => l.id === sel.id)
      : undefined;
  });
  if (selection.kind === null) return null;
  if (selection.kind === "component")
    return <ComponentPanel importId={selection.importId} id={selection.id} />;
  if (selection.kind === "layer") return <LayerPanel key={selection.id} id={selection.id} />;
  if (selection.kind === "source")
    return (
      <aside
        aria-label="Properties"
        className="bg-card flex w-80 shrink-0 flex-col border-r shadow-[4px_0_12px_-8px_rgb(0_0_0/0.25)]"
      >
        <Header icon={<Database className="size-4" />} title={selection.id} />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SourcePanel key={selection.id} id={selection.id} />
        </div>
      </aside>
    );

  let header: ReactNode;
  let body: ReactNode;
  if (selection.kind === "import") {
    const imp = imports?.find((i) => i.id === selection.id);
    header = (
      <Header
        icon={<Globe2 className="size-4" />}
        title={imp ? importName(imp.url) : (templateById(template)?.name ?? "Base style")}
      />
    );
    body = <StylePanel />;
  } else if (selection.kind === "feature" && layer) {
    const feature = layer.features.find((f) => f.properties.id === selection.featureId);
    if (!feature) return null;
    header = (
      <Header
        icon={<Pencil className="size-4" />}
        title={feature.properties.label?.trim() ? feature.properties.label : "Drawing"}
      />
    );
    body = (
      <FeaturePanel key={feature.properties.id} layer={layer} feature={feature} api={drawing} />
    );
  } else if (layer) {
    header = <Header icon={<Pencil className="size-4" />} title={layer.name} />;
    body = <DrawLayerPanel layer={layer} />;
  } else if (selection.kind === "drawLayer" || selection.kind === "feature") {
    return null;
  } else {
    body = <SelectionPanel />;
  }
  return (
    <aside
      aria-label="Properties"
      className="bg-card flex w-80 shrink-0 flex-col border-r shadow-[4px_0_12px_-8px_rgb(0_0_0/0.25)]"
    >
      {header}
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </aside>
  );
}
