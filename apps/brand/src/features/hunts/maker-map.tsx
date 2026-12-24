"use client";

import { Flag, Maximize2, MousePointer2, Plus, Redo2, Undo2, X } from "lucide-react";
import { useMemo, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { Layer, Marker, Source, useMap, type MapRef } from "react-map-gl/mapbox";

import { huntBounds } from "@wadzzo/geo/hunt-geometry";
import { DRAWING_KINDS, huntSections, type DrawingKind } from "@wadzzo/geo/hunt-paper";
import type { LatLng } from "@wadzzo/geo/map-geometry";
import { cutPuzzle } from "@wadzzo/geo/puzzle";
import { MAX_HUNT_SPOTS } from "@wadzzo/schemas/hunt";
import { cn } from "@wadzzo/ui/lib/cn";
import { PuzzlePieceMark } from "@wadzzo/ui/patterns/puzzle-piece";
import { Button } from "@wadzzo/ui/poster/button";

import {
  bendLine,
  moveSpot,
  placeDrawing,
  placeSpot,
  placeStart,
  removeDrawing,
  removeSpot,
  straighten,
  useHuntMaker,
  type HuntDraft,
  type Picked,
} from "./maker-store";
import { useHuntBrand } from "~/features/hunts/hunt-brand";
import { api } from "~/utils/api";

import { useMakerTool, type MakerTool } from "./maker-tool";
import { Stamp } from "./paper-canvas";

const LINE = "#7a3d12";
const LINE_PICKED = "#d64b12";
/** How far an arrow key moves what is picked, in screen pixels. */
const NUDGE: Record<string, [number, number]> = {
  ArrowLeft: [-6, 0],
  ArrowRight: [6, 0],
  ArrowUp: [0, -6],
  ArrowDown: [0, 6],
};

const DRAWING_LABEL: Record<DrawingKind, string> = {
  tree: "Tree",
  house: "House",
  hills: "Hills",
  water: "Water",
  ship: "Ship",
  puzzle: "Puzzle piece",
};

const move = (d: HuntDraft, p: NonNullable<Picked>, at: LatLng): HuntDraft =>
  p.kind === "start"
    ? placeStart(d, at)
    : p.kind === "spot"
      ? placeSpot(d, p.index, at)
      : p.kind === "line"
        ? bendLine(d, p.index, at)
        : placeDrawing(d, p.index, at);

/** Room around the hunt when it is framed, in screen pixels. */
export type Padding = { top: number; bottom: number; left: number; right: number };

/** Everything the hunt has on the map, as bounds to frame (null: nothing placed yet). */
export function huntDraftBounds() {
  const d = useHuntMaker.getState().draft;
  return huntBounds(
    [...(d.start ? [d.start] : []), ...d.spots, ...d.drawings.map((x) => x.at)],
    d.start ? huntSections(d.start, d.spots, d.bends) : [],
  );
}

/** Frames the whole hunt on `map`, leaving room for the card and bars (`padding`). */
export function fitHunt(map: MapRef | null, padding: Padding, duration = 600) {
  const b = huntDraftBounds();
  if (b)
    map?.fitBounds(
      [
        [b.minLng, b.minLat],
        [b.maxLng, b.maxLat],
      ],
      { padding, maxZoom: 17.5, duration },
    );
}

/**
 * The hunt on the /pins map while its card is open (docs/hunts): the start, spots, lines to bend
 * and drawings. Goes inside the map; clicks on the ground go to `tapHuntMap`. Mapbox is only the
 * surface to work on; the picture fans get is drawn separately.
 */
export function HuntMakerLayers({ locked }: { locked: boolean }) {
  const draft = useHuntMaker((s) => s.draft);
  const picked = useHuntMaker((s) => s.picked);
  const { change, drag, startDrag, pick } = useHuntMaker.getState();

  const sections = useMemo(
    () => (draft.start ? huntSections(draft.start, draft.spots, draft.bends) : []),
    [draft.start, draft.spots, draft.bends],
  );
  const pickedLine = picked?.kind === "line" ? picked.index : -1;
  // Each spot is its piece of the puzzle: cut from the cover, or the brand's picture before one.
  // The acting brand's picture when an admin works for a brand, else the signed-in brand's.
  const brand = useHuntBrand();
  const mine = api.fan.creator.meCreator.useQuery(undefined, {
    staleTime: 5 * 60_000,
    enabled: !brand,
  });
  const me = brand ? { data: { profileUrl: brand.profileUrl } } : mine;
  const puzzle = useMemo(() => cutPuzzle(Math.max(draft.spots.length, 1)), [draft.spots.length]);
  const picture = draft.coverImage ?? me.data?.profileUrl ?? null;

  const dot = (p: NonNullable<Picked>, at: LatLng, label: string, children: ReactNode) => (
    <Dot
      key={`${p.kind}-${"index" in p ? p.index : 0}`}
      at={at}
      label={label}
      locked={locked}
      picked={
        picked?.kind === p.kind &&
        (!("index" in p) || ("index" in picked && picked.index === p.index))
      }
      onPick={() => pick(p)}
      onDragStart={() => {
        startDrag();
        pick(p);
      }}
      onDrag={(to) => drag((d) => move(d, p, to))}
      onNudge={(to) => change((d) => move(d, p, to), p)}
      onRemove={
        p.kind === "spot"
          ? () => change((d) => removeSpot(d, p.index), null)
          : p.kind === "drawing"
            ? () => change((d) => removeDrawing(d, p.index), null)
            : undefined
      }
      raised={p.kind === "start" || p.kind === "spot"}
      shape={p.kind === "spot" ? "piece" : "round"}
    >
      {children}
    </Dot>
  );

  const end = draft.spots.length - 1;
  return (
    <>
      <HuntLines sections={sections} picked={pickedLine} />
      {draft.drawings.map((d, i) =>
        dot(
          { kind: "drawing", index: i },
          d.at,
          DRAWING_LABEL[d.kind],
          <span className="flex size-11 items-center justify-center rounded-full bg-[#f3dfb0]/90">
            <Stamp kind={d.kind} />
          </span>,
        ),
      )}
      {!locked &&
        sections.map((s, i) => {
          // The middle of a bent line is its middle point; a straight one has only two.
          const [a, b] = [s[Math.floor((s.length - 1) / 2)]!, s[Math.ceil((s.length - 1) / 2)]!];
          return dot(
            { kind: "line", index: i },
            { lng: (a[0] + b[0]) / 2, lat: (a[1] + b[1]) / 2 },
            `Bend the line to spot ${i + 1}`,
            // Small to look at, big enough to press.
            <span className="flex size-7 items-center justify-center">
              <span className="size-3.5 rounded-full border-[2.5px] border-[#7a3d12] bg-white" />
            </span>,
          );
        })}
      {draft.start &&
        dot(
          { kind: "start" },
          draft.start,
          "Start",
          <Round className="bg-[#1d64c8] text-white">
            <Flag className="size-4" />
          </Round>,
        )}
      {draft.spots.map((s, i) =>
        dot(
          { kind: "spot", index: i },
          s,
          i === end ? `Spot ${i + 1}, the end` : `Spot ${i + 1}`,
          <PuzzlePieceMark
            piece={puzzle.pieces[i] ?? puzzle.pieces[0]!}
            image={picture}
            size={58}
            badge={i === end ? <X className="size-3" strokeWidth={3.5} /> : i + 1}
            badgeClassName={i === end ? "bg-[#b3261e]" : undefined}
          />,
        ),
      )}
    </>
  );
}

/** The hunt's tools, over the map: Move, Add spot and the drawings. */
export function HuntMakerToolbar({ className }: { className?: string }) {
  const tool = useMakerTool((s) => s.tool);
  const setTool = useMakerTool((s) => s.setTool);
  const pick = useHuntMaker((s) => s.pick);
  const choose = (t: MakerTool) => {
    setTool(t);
    if (t !== "move") pick(null);
  };
  return (
    <div
      role="toolbar"
      aria-label="Map tools"
      className={cn(
        "bg-card flex max-w-full gap-1 overflow-x-auto rounded-xl border p-1 shadow-sm",
        className,
      )}
    >
      <ToolButton on={tool === "move"} onClick={() => choose("move")} label="Move">
        <MousePointer2 className="size-4" />
        <span className="hidden sm:inline">Move</span>
      </ToolButton>
      <ToolButton on={tool === "spot"} onClick={() => choose("spot")} label="Add spot">
        <Plus className="size-4" /> Add spot
      </ToolButton>
      {DRAWING_KINDS.map((k) => (
        <ToolButton
          key={k}
          on={tool === k}
          onClick={() => choose(k)}
          label={`Draw: ${DRAWING_LABEL[k].toLowerCase()}`}
        >
          {/* Ink on paper: the drawings are dark in both themes. */}
          <span className="flex size-7 items-center justify-center rounded-full bg-[#f3dfb0]">
            <Stamp kind={k} size={24} />
          </span>
        </ToolButton>
      ))}
    </div>
  );
}

/** The dashed way to each spot, outlined so it reads on every map style. */
export function HuntLines({
  sections,
  picked = -1,
  id = "hunt-lines",
}: {
  sections: [number, number][][];
  picked?: number;
  /** The map source's name: one per drawing of lines (the open hunt, every other hunt). */
  id?: string;
}) {
  const data = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: sections.map((coordinates, i) => ({
        type: "Feature" as const,
        properties: { picked: i === picked },
        geometry: { type: "LineString" as const, coordinates },
      })),
    }),
    [sections, picked],
  );
  return (
    <Source id={id} type="geojson" data={data}>
      <Layer
        id={`${id}-edge`}
        type="line"
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": "#ffffff",
          "line-width": 7,
          "line-opacity": 0.85,
          "line-emissive-strength": 1,
        }}
      />
      <Layer
        id={id}
        type="line"
        paint={{
          "line-color": ["case", ["get", "picked"], LINE_PICKED, LINE],
          "line-width": 3.4,
          "line-dasharray": [2.4, 2],
          "line-emissive-strength": 1,
        }}
      />
    </Source>
  );
}

function Dot({
  at,
  label,
  picked,
  locked,
  raised,
  shape,
  onPick,
  onDragStart,
  onDrag,
  onNudge,
  onRemove,
  children,
}: {
  at: LatLng;
  label: string;
  picked: boolean;
  locked: boolean;
  raised: boolean;
  /** A spot is a puzzle piece (a squarer outline when picked); the rest are round. */
  shape: "round" | "piece";
  onPick: () => void;
  onDragStart: () => void;
  onDrag: (to: LatLng) => void;
  /** An arrow key was pressed. */
  onNudge: (to: LatLng) => void;
  /** Delete was pressed; absent where there is nothing to delete. */
  onRemove?: () => void;
  children: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const { current: map } = useMap();
  const onKeyDown = (e: KeyboardEvent) => {
    if (locked) return;
    if (onRemove && (e.key === "Delete" || e.key === "Backspace")) {
      e.preventDefault();
      return onRemove();
    }
    const by = NUDGE[e.key];
    if (!by || !map) return;
    // Not the map: its own arrow keys pan it.
    e.preventDefault();
    e.stopPropagation();
    const from = map.project([at.lng, at.lat]);
    const to = map.unproject([from.x + by[0], from.y + by[1]]);
    onNudge({ lat: to.lat, lng: to.lng });
  };
  return (
    <Marker
      latitude={at.lat}
      longitude={at.lng}
      draggable={!locked}
      style={{ zIndex: picked ? 3 : raised ? 2 : 1 }}
      onDragStart={() => {
        setDragging(true);
        onDragStart();
      }}
      onDrag={(e) => onDrag({ lat: e.lngLat.lat, lng: e.lngLat.lng })}
      onDragEnd={() => setDragging(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-pressed={picked}
        title={label}
        onClick={(e) => {
          // The map's own mouse handling keeps a click from focusing it: arrow keys need that.
          e.currentTarget.focus({ preventScroll: true });
          onPick();
        }}
        onKeyDown={onKeyDown}
        className={cn(
          "block outline-none focus-visible:ring-4 focus-visible:ring-[#ff9d1f]",
          shape === "piece" ? "rounded-lg" : "rounded-full",
          !locked && (dragging ? "cursor-grabbing" : "cursor-grab"),
          picked && "ring-4 ring-[#ff9d1f]",
        )}
      >
        {children}
      </button>
    </Marker>
  );
}

const Round = ({ className, ...props }: ComponentProps<"span">) => (
  <span
    className={cn(
      "font-hud flex size-9 items-center justify-center rounded-full border-2 border-white text-sm font-bold shadow-md",
      className,
    )}
    {...props}
  />
);

function ToolButton({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold",
        on ? "bg-primary text-primary-foreground" : "hover:bg-surface-2",
      )}
    >
      {children}
    </button>
  );
}

/** Over the map: what to do next, or what can be done with what is picked. */
export function HuntPickedBar({
  locked,
  onFit,
  className,
}: {
  locked: boolean;
  onFit: () => void;
  className?: string;
}) {
  const { draft, picked, past, future } = useHuntMaker();
  const tool = useMakerTool((s) => s.tool);
  const { change, undo, redo } = useHuntMaker.getState();
  const n = draft.spots.length;
  const button = (label: string, onClick: () => void, disabled = false) => (
    <Button key={label} size="sm" variant="outline" onClick={onClick} disabled={disabled}>
      {label}
    </Button>
  );

  let text: string;
  let actions: ReactNode = null;
  if (locked) text = "This map can't change any more.";
  else if (picked?.kind === "spot") {
    const i = picked.index;
    text = i === n - 1 ? `Spot ${i + 1} of ${n}, the end` : `Spot ${i + 1} of ${n}`;
    const reorder = (to: number) => change((d) => moveSpot(d, i, to), { kind: "spot", index: to });
    actions = [
      button("Earlier", () => reorder(i - 1), i === 0),
      button("Later", () => reorder(i + 1), i === n - 1),
      button("Delete", () => change((d) => removeSpot(d, i), null)),
    ];
  } else if (picked?.kind === "line") {
    const i = picked.index;
    text = `Line to spot ${i + 1}. Drag its dot to bend it.`;
    actions = button("Make it straight", () => change((d) => straighten(d, i)));
  } else if (picked?.kind === "drawing") {
    const i = picked.index;
    text = "Drawing";
    actions = button("Delete", () => change((d) => removeDrawing(d, i), null));
  } else if (!draft.start) text = "Tap the map where fans begin.";
  else if (picked?.kind === "start" && n) text = "Start. Drag it to where fans begin.";
  else if (tool === "move") text = "Drag a spot, a line's dot or a drawing. Tap one to change it.";
  else if (tool !== "spot") text = "Tap the map to place the drawing.";
  else if (n >= MAX_HUNT_SPOTS) text = `${MAX_HUNT_SPOTS} spots is the most a hunt can have.`;
  else text = `Tap the map to add spot ${n + 1}. The newest spot is the end.`;

  return (
    <div className={cn("pointer-events-none flex justify-center", className)}>
      <div className="bg-card pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm shadow-sm">
        <span aria-live="polite">{text}</span>
        {actions}
        {!locked && (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={undo}
              disabled={!past.length}
              aria-label="Undo"
              title="Undo"
            >
              <Undo2 />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={redo}
              disabled={!future.length}
              aria-label="Redo"
              title="Redo"
            >
              <Redo2 />
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={onFit}
          disabled={!draft.start}
          aria-label="Show the whole hunt"
          title="Show the whole hunt"
        >
          <Maximize2 />
        </Button>
      </div>
    </div>
  );
}
