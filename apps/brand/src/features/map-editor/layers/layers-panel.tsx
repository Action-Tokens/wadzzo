"use client";

import {
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  FileUp,
  Filter,
  GripVertical,
  Layers3,
  PenLine,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";

import {
  classicFolders,
  componentKeys,
  duplicateLayer,
  hasImports,
  isLayerVisible,
  layerSlot,
  mainColorProp,
  moveLayer,
  removeLayer,
  setLayerVisible,
  slotGroups,
  STANDARD_COMPONENTS,
  styleLayersTopFirst,
  THEMES,
  uniqueLayerId,
  type DrawLayer,
  type LayerSpecification,
  type Slot,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@wadzzo/ui/poster/dropdown-menu";

import { addDrawLayer, DRAWING_FILE_TYPES, DrawLayerRow, importDrawings } from "../draw/draw-panel";
import { useImportSchema } from "../simple/style-panel";
import { useEditor } from "../state/editor-store";
import { AddLayerDialog } from "./add-layer-dialog";
import { COMPONENT_ICON, LAYER_TYPE_ICON, LAYER_TYPE_LABEL } from "./layer-icons";

const DRAG_TYPE = "application/x-wz-layer";

/** Runs a layer operation on light and dark alike (layers are the same in both). */
function onBothThemes(op: (style: StyleSpecification) => void) {
  useEditor.getState().apply((d) => {
    for (const t of THEMES) op(d.styles[t]);
  });
}

const TOOL =
  "grid size-7 place-items-center rounded-md text-foreground/80 transition hover:bg-foreground/5 disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-4";

/* ---------------------------------------------------------------------------------------- */

/** One of the style's own layers: type icon, colour, name; hide, drag to move, click to edit. */
function StyleLayerRow({ layer, filter }: { layer: LayerSpecification; filter: string }) {
  const selected = useEditor((s) => s.selection.kind === "layer" && s.selection.id === layer.id);
  const select = useEditor((s) => s.select);
  const [over, setOver] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  // A layer picked elsewhere (just added, an error, the map) comes into view.
  useEffect(() => {
    if (selected) row.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const visible = isLayerVisible(layer);
  const Icon = LAYER_TYPE_ICON[layer.type] ?? Layers3;
  const colorProp = mainColorProp(layer.type);
  const color = colorProp
    ? (layer as { paint?: Record<string, unknown> }).paint?.[colorProp]
    : undefined;
  if (filter && !layer.id.toLowerCase().includes(filter)) return null;

  const onDrop = (e: DragEvent) => {
    const id = e.dataTransfer.getData(DRAG_TYPE);
    setOver(false);
    if (!id || id === layer.id) return;
    e.preventDefault();
    e.stopPropagation();
    // Dropped on a row: it goes just above it, in the same slot.
    onBothThemes((st) => moveLayer(st, id, { aboveId: layer.id, slot: layerSlot(layer) }));
  };

  return (
    <li
      ref={row}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, layer.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        "group relative flex h-7 items-center gap-1.5 rounded-md pr-1 pl-1.5 text-[13px]",
        selected ? "bg-primary/15 text-foreground" : "hover:bg-foreground/5",
        over && "before:bg-primary before:absolute before:inset-x-1 before:-top-px before:h-0.5",
      )}
    >
      <span
        aria-hidden
        className="size-3 shrink-0 rounded-sm border"
        style={{ background: typeof color === "string" ? color : "transparent" }}
      />
      <Icon className={cn("size-3.5 shrink-0", !visible && "opacity-40")} />
      <button
        type="button"
        onClick={() => select({ kind: "layer", id: layer.id })}
        title={`${layer.id} · ${LAYER_TYPE_LABEL[layer.type] ?? layer.type}`}
        className={cn("min-w-0 flex-1 truncate text-left", !visible && "text-muted-foreground")}
      >
        {layer.id}
      </button>
      <button
        type="button"
        aria-label={visible ? `Hide ${layer.id}` : `Show ${layer.id}`}
        onClick={() => onBothThemes((st) => setLayerVisible(st, layer.id, !visible))}
        className={cn(
          "hover:bg-foreground/10 grid size-6 place-items-center rounded transition [&_svg]:size-3.5",
          visible && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
      >
        {visible ? <Eye /> : <EyeOff />}
      </button>
      <GripVertical
        aria-hidden
        className="text-muted-foreground size-3.5 shrink-0 cursor-grab opacity-0 group-hover:opacity-100"
      />
    </li>
  );
}

/** A dashed box for one of Standard's slots: your layers in it, or a place to drop one. */
function SlotBox({
  slot,
  label,
  children,
  empty,
}: {
  slot: Slot | null;
  label: string;
  children?: ReactNode;
  empty: boolean;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(DRAG_TYPE);
        setOver(false);
        if (!id) return;
        e.preventDefault();
        onBothThemes((st) => moveLayer(st, id, { aboveId: null, slot }));
      }}
      className={cn(
        "relative my-1.5 rounded-md border border-dashed px-1 pt-2.5 pb-1",
        over ? "border-primary bg-primary/5" : "border-foreground/20",
      )}
    >
      <span className="bg-card text-muted-foreground absolute -top-2 left-2 px-1 text-[10px] font-semibold tracking-wide uppercase">
        {label}
      </span>
      {empty ? (
        <p className="text-muted-foreground/70 px-1.5 py-1 text-[11px]">Drop layers here</p>
      ) : (
        children
      )}
    </div>
  );
}

/** A part of the basemap (Studio's component rows): click to see its options. */
function ComponentRow({
  importId,
  id,
  title,
  icon,
}: {
  importId: string;
  id: string;
  title: string;
  icon: keyof typeof COMPONENT_ICON;
}) {
  const selected = useEditor(
    (s) =>
      s.selection.kind === "component" &&
      s.selection.id === id &&
      s.selection.importId === importId,
  );
  const select = useEditor((s) => s.select);
  const Icon = COMPONENT_ICON[icon];
  return (
    <li>
      <button
        type="button"
        onClick={() => select(selected ? { kind: null } : { kind: "component", importId, id })}
        className={cn(
          "flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-[13px]",
          selected ? "bg-primary/15" : "hover:bg-foreground/5",
        )}
      >
        <Icon className="size-3.5 shrink-0" />
        <span className="truncate">{title}</span>
      </button>
    </li>
  );
}

/** Drawing layers (pins of your own: zones, routes, labels), drawn on top. */
function Drawings({ drawings, filter }: { drawings: DrawLayer[]; filter: string }) {
  const activeId = useEditor((s) => s.drawLayerId);
  const shown = [...drawings]
    .reverse()
    .filter((l) => !filter || l.name.toLowerCase().includes(filter));
  if (!shown.length) return null;
  return (
    <ul className="space-y-0.5">
      {shown.map((l, i) => (
        <DrawLayerRow
          key={l.id}
          layer={l}
          active={l.id === activeId}
          first={i === 0}
          last={i === shown.length - 1}
        />
      ))}
    </ul>
  );
}

/** A folder of layers (classic styles), named like Studio: "Land & water" + "water". */
function Folder({
  title,
  detail,
  ids,
  children,
}: {
  title: string;
  detail?: string;
  ids: string[];
  children: ReactNode;
}) {
  const holdsSelected = useEditor(
    (s) => s.selection.kind === "layer" && ids.includes(s.selection.id),
  );
  // Open when the selected layer is inside, until someone folds it by hand.
  const [manual, setManual] = useState<boolean | null>(null);
  const [held, setHeld] = useState(holdsSelected);
  if (held !== holdsSelected) {
    setHeld(holdsSelected);
    setManual(null);
  }
  const open = manual ?? holdsSelected;
  const setOpen = (next: (o: boolean) => boolean) => setManual(next(open));
  const count = ids.length;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="hover:bg-foreground/5 flex h-7 w-full items-center gap-1.5 rounded-md px-1 text-left text-[13px]"
      >
        <ChevronDown
          className={cn("size-3.5 shrink-0 transition-transform", !open && "-rotate-90")}
        />
        <span className="min-w-0 flex-1 truncate">
          {title}
          {detail && <span className="text-muted-foreground ml-1">{detail}</span>}
        </span>
        <span className="text-muted-foreground text-[11px]">{count}</span>
      </button>
      {open && <ul className="ml-3 border-l pl-1">{children}</ul>}
    </li>
  );
}

/* ---------------------------------------------------------------------------------------- */

/** The list for a style built on Mapbox Standard: slots and the basemap's parts, top to bottom. */
function StandardList({
  style,
  drawings,
  filter,
}: {
  style: StyleSpecification;
  drawings: DrawLayer[];
  filter: string;
}) {
  const importId = style.imports?.[0]?.id ?? "basemap";
  const schema = useImportSchema(importId);
  const bySlot = slotGroups(style);
  const byId = new Map(style.layers.map((l) => [l.id, l]));
  const rows = (ids: string[]) =>
    ids.map((id) => <StyleLayerRow key={id} layer={byId.get(id)!} filter={filter} />);
  const slotBox = (slot: Slot) => {
    const ids = bySlot[slot];
    const withDrawings = slot === "top" && drawings.length > 0;
    return (
      <SlotBox key={`slot-${slot}`} slot={slot} label={slot} empty={!ids.length && !withDrawings}>
        {withDrawings && <Drawings drawings={drawings} filter={filter} />}
        <ul>{rows(ids)}</ul>
      </SlotBox>
    );
  };
  const components = STANDARD_COMPONENTS.filter((c) => !schema || componentKeys(c, schema).length);
  return (
    <div>
      {bySlot.none.length > 0 && <ul>{rows(bySlot.none)}</ul>}
      {components.map((c) => (
        <div key={c.id}>
          {c.slotAbove && slotBox(c.slotAbove)}
          {(!filter || c.title.toLowerCase().includes(filter)) && (
            <ul>
              <ComponentRow importId={importId} id={c.id} title={c.title} icon={c.icon} />
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

/** The list for a classic style: drawings, then the style's layers in folders. */
function ClassicList({
  style,
  drawings,
  filter,
}: {
  style: StyleSpecification;
  drawings: DrawLayer[];
  filter: string;
}) {
  const byId = new Map(style.layers.map((l) => [l.id, l]));
  const folders = classicFolders(style);
  return (
    <div className="space-y-1">
      {drawings.length > 0 && (
        <section className="pb-1">
          <h4 className="text-muted-foreground px-1.5 pb-0.5 text-[10px] font-semibold tracking-wide uppercase">
            Drawings
          </h4>
          <Drawings drawings={drawings} filter={filter} />
        </section>
      )}
      <ul>
        {folders.map((f) => {
          const layers = f.ids.map((id) => byId.get(id)!);
          // Searching opens every folder that has a match by listing its layers flat.
          if (filter)
            return layers.map((l) => <StyleLayerRow key={l.id} layer={l} filter={filter} />);
          return (
            <Folder key={f.key} title={f.title} detail={f.detail} ids={f.ids}>
              {layers.map((l) => (
                <StyleLayerRow key={l.id} layer={l} filter="" />
              ))}
            </Folder>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The sidebar's Layers tab (Mapbox Studio layout): a toolbar (add, duplicate, hide, delete,
 * search), then everything the map draws, top to bottom.
 */
export function LayersPanel() {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const drawings = useEditor((s) => s.doc?.drawings);
  const selection = useEditor((s) => s.selection);
  const select = useEditor((s) => s.select);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const filter = query.trim().toLowerCase();

  const own = useMemo(() => (style ? styleLayersTopFirst(style) : []), [style]);
  if (!style || !drawings) return null;
  const selectedLayer =
    selection.kind === "layer" ? style.layers.find((l) => l.id === selection.id) : undefined;
  const selectedDrawing =
    selection.kind === "drawLayer" ? drawings.find((l) => l.id === selection.id) : undefined;
  const shownCount = own.filter(isLayerVisible).length + drawings.filter((l) => l.visible).length;
  const total = own.length + drawings.length;

  const duplicate = () => {
    if (selectedLayer) {
      const doc = useEditor.getState().doc!;
      const id = uniqueLayerId(
        THEMES.map((t) => doc.styles[t]),
        selectedLayer.id,
      );
      onBothThemes((st) => void duplicateLayer(st, selectedLayer.id, id));
      select({ kind: "layer", id });
    }
  };
  const toggleHidden = () => {
    if (selectedLayer) {
      const visible = isLayerVisible(selectedLayer);
      onBothThemes((st) => setLayerVisible(st, selectedLayer.id, !visible));
    } else if (selectedDrawing) {
      useEditor.getState().apply((d) => {
        const l = d.drawings.find((x) => x.id === selectedDrawing.id);
        if (l) l.visible = !l.visible;
      });
    }
  };
  const remove = () => {
    if (selectedLayer) onBothThemes((st) => removeLayer(st, selectedLayer.id));
    else if (selectedDrawing)
      useEditor.getState().apply((d) => {
        d.drawings = d.drawings.filter((x) => x.id !== selectedDrawing.id);
      });
    select({ kind: null });
    setDeleting(false);
  };
  const target = selectedLayer?.id ?? selectedDrawing?.name;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-0.5 border-b px-2 py-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Add"
            title="Add a layer"
            className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-md hover:opacity-90 [&_svg]:size-4"
          >
            <Plus />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onSelect={() => setAdding(true)}>
              <Layers3 /> Style layer
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={addDrawLayer}>
              <PenLine /> Drawing layer
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => file.current?.click()}>
              <FileUp /> Import drawings (GeoJSON, KML, GPX)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <input
          ref={file}
          type="file"
          accept={DRAWING_FILE_TYPES}
          className="hidden"
          onChange={(e) => {
            void importDrawings(e.target.files?.[0]).finally(() => {
              if (file.current) file.current.value = "";
            });
          }}
        />
        <button
          type="button"
          className={TOOL}
          disabled={!selectedLayer}
          onClick={duplicate}
          title="Duplicate"
          aria-label="Duplicate"
        >
          <Copy />
        </button>
        <button
          type="button"
          className={TOOL}
          disabled={!selectedLayer && !selectedDrawing}
          onClick={toggleHidden}
          title="Hide or show"
          aria-label="Hide or show"
        >
          <EyeOff />
        </button>
        <button
          type="button"
          className={TOOL}
          disabled={!target}
          onClick={() => setDeleting(true)}
          title="Delete"
          aria-label="Delete"
        >
          <Trash2 />
        </button>
        <span className="flex-1" />
        <span className="text-muted-foreground text-[11px] tabular-nums" title="Shown / all layers">
          {shownCount}/{total}
        </span>
        <button
          type="button"
          className={cn(TOOL, (searching || filter) && "bg-foreground/10")}
          onClick={() => {
            setSearching((s) => !s);
            setQuery("");
          }}
          title="Find a layer"
          aria-label="Find a layer"
        >
          <Filter />
        </button>
      </div>
      {searching && (
        <div className="relative shrink-0 border-b px-2 py-1.5">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a layer"
            aria-label="Find a layer"
            className="bg-muted focus:ring-primary/40 h-7 w-full rounded-md px-2 pr-7 text-[13px] outline-none focus:ring-2"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-3.5 -translate-y-1/2 [&_svg]:size-3.5"
            >
              <X />
            </button>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
        {hasImports(style) ? (
          <StandardList style={style} drawings={drawings} filter={filter} />
        ) : (
          <ClassicList style={style} drawings={drawings} filter={filter} />
        )}
      </div>

      <AddLayerDialog open={adding} onOpenChange={setAdding} aboveId={selectedLayer?.id} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        destructive
        title={`Delete ${target ?? "this layer"}?`}
        description="It goes from the light and dark map. You can undo this."
        confirmLabel="Delete"
        onConfirm={remove}
      />
    </div>
  );
}
