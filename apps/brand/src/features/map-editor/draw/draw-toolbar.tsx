"use client";

import {
  Circle,
  Copy,
  Hexagon,
  Map as MapIcon,
  MousePointer2,
  PenLine,
  RectangleHorizontal,
  Spline,
  Trash2,
  Type,
  type LucideIcon,
  ScanSearch,
} from "lucide-react";

import { cn } from "@wadzzo/ui/lib/cn";

import { useEditor, type DrawTool } from "../state/editor-store";
import type { DrawingApi } from "./use-drawing";

const TOOLS: { tool: DrawTool; icon: LucideIcon; label: string; key?: string }[] = [
  { tool: "select", icon: MousePointer2, label: "Select", key: "V" },
  { tool: "point", icon: MapIcon, label: "Point", key: "P" },
  { tool: "linestring", icon: Spline, label: "Line", key: "L" },
  { tool: "polygon", icon: Hexagon, label: "Area", key: "A" },
  { tool: "rectangle", icon: RectangleHorizontal, label: "Rectangle" },
  { tool: "circle", icon: Circle, label: "Circle", key: "C" },
  { tool: "freehand", icon: PenLine, label: "Freehand" },
  { tool: "text", icon: Type, label: "Text", key: "T" },
  { tool: "inspect", icon: ScanSearch, label: "Inspect features", key: "I" },
];

/** The floating drawing toolbar, top-centre of the canvas (docs/map-editor §8.2). */
export function DrawToolbar({ api }: { api: DrawingApi }) {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const hasFeature = useEditor((s) => s.selection.kind === "feature");
  const layerName = useEditor((s) => s.doc?.drawings.find((l) => l.id === s.drawLayerId)?.name);
  return (
    <div className="absolute top-3 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-1">
      <div
        role="toolbar"
        aria-label="Drawing tools"
        data-tour="draw"
        className="bg-card/95 flex items-center gap-0.5 rounded-xl border p-1 shadow-lg backdrop-blur"
      >
        {TOOLS.map(({ tool: t, icon: Icon, label, key }) => (
          <button
            key={t}
            type="button"
            aria-pressed={tool === t}
            aria-label={label}
            title={key ? `${label} (${key})` : label}
            onClick={() => setTool(t)}
            className={cn(
              "grid size-8 place-items-center rounded-lg transition",
              tool === t ? "bg-primary text-primary-foreground" : "hover:bg-surface-2",
            )}
          >
            <Icon className="size-4" />
          </button>
        ))}
        <span className="bg-border mx-1 h-5 w-px" />
        <button
          type="button"
          aria-label="Duplicate"
          title="Duplicate (⌘D)"
          disabled={!hasFeature}
          onClick={api.duplicateSelection}
          className="hover:bg-surface-2 grid size-8 place-items-center rounded-lg disabled:opacity-30"
        >
          <Copy className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Delete"
          title="Delete (⌫)"
          disabled={!hasFeature}
          onClick={api.deleteSelection}
          className="hover:bg-surface-2 hover:text-destructive grid size-8 place-items-center rounded-lg disabled:opacity-30"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      {tool !== "select" && tool !== "inspect" && (
        <span className="rounded-md bg-black/70 px-2 py-0.5 text-[11px] text-white">
          Drawing on {layerName ?? "a new layer"} ·{" "}
          {tool === "polygon" || tool === "linestring"
            ? "click to add points, click the last point to finish"
            : tool === "freehand"
              ? "click, move, click to finish"
              : tool === "circle" || tool === "rectangle"
                ? "click, move, click"
                : "click to place"}
        </span>
      )}
    </div>
  );
}
