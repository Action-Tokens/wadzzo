"use client";

import { AnimatePresence, animate, motion, type MotionValue, type PanInfo } from "framer-motion";
import { Map as MapIcon, Navigation, Puzzle, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { distanceMeters } from "@wadzzo/ar-core/ar/geo";
import type { GeoFix } from "@wadzzo/ar-core/ar/types";
import { paperLayout } from "@wadzzo/geo/hunt-paper";

import { PaperMap } from "~/components/hunts/PaperMap";
import { PuzzleBoard } from "~/components/hunts/PuzzleBoard";
import { panelHeights, restingSize, sizeFor, type PanelSize } from "~/lib/ar/huntPanel";
import { distanceLabel, nextSpot, useFollowHunt, type FanHunt } from "~/lib/ar/hunts";
import { arView } from "~/lib/ar/view";

/** After the fan moves the map by hand, it is left alone this long. */
const HANDS_OFF_MS = 10_000;
/** A location less sure than this, metres, is still being found. */
const ROUGH_FIX_M = 50;

const RESIZE = { type: "spring", stiffness: 420, damping: 40 } as const;

/** Which way the camera looks, degrees from north. Null without motion data. */
const readHeading = () => {
  const view = arView.read();
  if (!view) return null;
  const [x = 0, , z = 0] = view.forward;
  return (Math.atan2(x, -z) * 180) / Math.PI;
};

/** The pieces so far. The piece just taken counts at once, before the new progress has loaded. */
const foundPieces = (h: FanHunt, fresh: number | null) =>
  h.spots.map((s, i) => s.done || i === fresh);

/**
 * The hunt being played, over the lower part of the camera view (docs/hunts): the clue to the next
 * spot and the hunt's own treasure map with the fan on it. `HuntButton` opens it; the cross, or
 * dragging it down, puts it away. It is large while the spot is far and makes room for the camera
 * near it, until the fan drags it: then it stays as they left it. `height` is shared with the camera
 * view, which keeps its middle in the part still showing.
 */
export function HuntPanel({
  hunt: h,
  others,
  fix,
  fresh,
  height,
  onPuzzle,
  onClose,
}: {
  hunt: FanHunt;
  /** Every hunt being played here, this one too, to choose from. */
  others: FanHunt[];
  fix: GeoFix | null;
  /** 0-based: the piece just taken, while it flies into its place. */
  fresh: number | null;
  height: MotionValue<number>;
  onPuzzle: () => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ screen: 0, bar: 0 });
  const [auto, setAuto] = useState<PanelSize>("half");
  const [chosen, setChosen] = useState<PanelSize | null>(null);

  // In any order, the nearest spot not found yet.
  const next = nextSpot(h, fix);
  const distance = fix && next ? distanceMeters(fix, next) : null;
  const wanted = sizeFor(distance, auto);
  // Not while a piece is still flying in: the next spot may be far.
  if (fresh === null && wanted !== auto) setAuto(wanted);

  const map = Boolean(h.mapImage);
  const size = chosen ?? auto;
  const heights = useMemo(() => panelHeights(space.screen, space.bar, map), [space, map]);

  useEffect(() => {
    const measure = () =>
      setSpace({
        screen: root.current?.parentElement?.clientHeight ?? 0,
        bar: head.current?.offsetHeight ?? 0,
      });
    const watch = new ResizeObserver(measure);
    if (head.current) watch.observe(head.current);
    if (root.current?.parentElement) watch.observe(root.current.parentElement);
    measure();
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!space.screen) return;
    const move = animate(height, heights[size], RESIZE);
    if (size === "closed") void move.then(() => closed.current());
    return () => move.stop();
  }, [height, heights, size, space.screen]);
  const closed = useRef(onClose);
  useEffect(() => {
    closed.current = onClose;
  }, [onClose]);
  // The camera view has the whole screen again once the hunt is off it.
  useEffect(() => () => height.set(0), [height]);

  const from = useRef(0);
  const drag = {
    onPanStart: () => {
      height.stop();
      from.current = height.get();
    },
    onPan: (_: PointerEvent, i: PanInfo) =>
      height.set(Math.min(heights.full + 24, Math.max(0, from.current - i.offset.y))),
    onPanEnd: (_: PointerEvent, i: PanInfo) => {
      const to = restingSize(heights, height.get(), -i.velocity.y);
      setChosen(to);
      // Back to the size it had: nothing changes above, so it is sent home here.
      animate(height, heights[to], RESIZE);
    },
  };

  const nextPin = next?.pinId && !next.unavailable ? next.pinId : null;
  const rough = !fix || fix.accuracy > ROUGH_FIX_M;

  return (
    <motion.section
      ref={root}
      aria-label={`Treasure map: ${h.title}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      style={{ height }}
      onKeyDown={(e) => e.key === "Escape" && setChosen("closed")}
      className="border-ar-line bg-ar-surface absolute inset-x-0 bottom-0 z-30 flex flex-col overflow-hidden rounded-t-[22px] border-t shadow-[0_-10px_30px_rgba(0,0,0,0.45)]"
    >
      <motion.div
        ref={head}
        {...drag}
        className="shrink-0 touch-none px-4"
        style={{ paddingBottom: map ? 10 : "max(12px, var(--ar-safe-bottom))" }}
      >
        {map ? (
          <button
            type="button"
            onClick={() => setChosen(size === "half" ? "full" : "half")}
            aria-label={size === "full" ? "Make the map small" : "Make the map larger"}
            className="mx-auto flex h-6 w-24 items-center justify-center"
          >
            <span className="bg-ar-dim/60 h-1.5 w-11 rounded-full" />
          </button>
        ) : (
          <div className="h-3" />
        )}
        {others.length > 1 && (
          <div
            role="group"
            aria-label="Your hunts here"
            className="-mx-4 mb-2 flex touch-pan-x [scrollbar-width:none] gap-2 overflow-x-auto px-4"
          >
            {others.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={o.id === h.id}
                onClick={() => useFollowHunt.getState().follow(o.id)}
                className="border-ar-line text-ar-text flex h-10 max-w-[70%] shrink-0 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold aria-pressed:border-transparent aria-pressed:bg-[#ffb629] aria-pressed:text-[#3a2208]"
              >
                <span className="truncate">{o.title}</span>
                <span className="tabular-nums">
                  {o.progress.done}/{o.spots.length}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="flex min-h-11 items-center gap-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            {fresh !== null ? (
              <p className="text-ar-green-hot text-[16px] font-bold">Piece {fresh + 1} obtained</p>
            ) : next ? (
              <>
                <p className="text-ar-green-hot text-[12px] font-semibold tabular-nums">
                  Spot {next.position} of {h.spots.length}
                  {distance !== null && ` · ${distanceLabel(distance)} away`}
                </p>
                <p className="text-ar-text line-clamp-3 text-[14.5px] leading-snug font-medium">
                  {next.unavailable ? "This spot is no longer available." : next.clue}
                </p>
              </>
            ) : (
              <p className="text-ar-text text-[14.5px] font-medium">You found every piece.</p>
            )}
          </div>
          {nextPin && fresh === null && (
            <Link
              href={`/directions/${nextPin}?mode=walk`}
              draggable={false}
              aria-label={`Directions to spot ${next!.position}`}
              className="bg-ar-green flex size-11 shrink-0 items-center justify-center rounded-full text-black"
            >
              <Navigation size={18} strokeWidth={2.4} />
            </Link>
          )}
          <button
            type="button"
            autoFocus
            onClick={() => setChosen("closed")}
            aria-label="Close the map"
            className="border-ar-line text-ar-text flex size-11 shrink-0 items-center justify-center rounded-full border"
          >
            <X size={19} strokeWidth={2.4} />
          </button>
        </div>
      </motion.div>

      {map && (
        <div className="relative min-h-0 flex-1">
          <MapView key={h.id} hunt={h} fix={fix} />
          {rough && (
            <p
              role="status"
              className="absolute top-2 left-3 rounded-full bg-black/70 px-3 py-1 text-[12px] font-semibold text-white"
            >
              Finding your location…
            </p>
          )}
          <button
            type="button"
            onClick={onPuzzle}
            aria-label={`Your puzzle: ${foundPieces(h, fresh).filter(Boolean).length} of ${h.spots.length} pieces. Open it large.`}
            className="absolute right-3 w-[92px] rounded-lg drop-shadow-lg"
            style={{ bottom: "max(12px, var(--ar-safe-bottom))" }}
          >
            <PuzzleBoard
              cover={h.coverImage}
              found={foundPieces(h, fresh)}
              current={next ? next.position - 1 : null}
              fresh={fresh}
            />
          </button>
        </div>
      )}
    </motion.section>
  );
}

/** The paper map as wide as the panel, moved up and down so the fan and the next spot are in view. */
function MapView({ hunt: h, fix }: { hunt: FanHunt; fix: GeoFix | null }) {
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(0);
  const next = nextSpot(h, fix);
  const layout = useMemo(
    () => (h.map ? paperLayout({ ...h.map, spots: h.spots }) : null),
    [h.map, h.spots],
  );
  // The middle of what matters, as a share of the paper's height, in steps so it doesn't creep.
  const spotY = next && layout ? layout.spots[next.position - 1]![1] : null;
  const youY = fix && layout ? Math.min(1, Math.max(0, layout.place(fix)[1])) : null;
  const middle =
    spotY === null ? null : Math.round((youY === null ? spotY : (spotY + youY) / 2) * 25) / 25;

  useEffect(() => {
    const el = box.current;
    if (!el || middle === null) return;
    const show = (behavior: ScrollBehavior) => {
      if (Date.now() - touched.current < HANDS_OFF_MS) return;
      el.scrollTo({ top: middle * el.scrollHeight - el.clientHeight / 2, behavior });
    };
    show("smooth");
    const watch = new ResizeObserver(() => show("instant"));
    watch.observe(el);
    return () => watch.disconnect();
  }, [middle]);

  const hold = () => {
    touched.current = Date.now();
  };
  return (
    <div
      ref={box}
      onPointerDown={hold}
      onWheel={hold}
      className="h-full touch-pan-y [scrollbar-width:none] overflow-y-auto overscroll-contain"
    >
      <PaperMap hunt={h} you={fix} heading={readHeading} />
    </div>
  );
}

/** Opens the hunt's map, in reach of the thumb. It says how far the next spot is. */
export function HuntButton({
  hunt: h,
  count,
  fix,
  onOpen,
}: {
  hunt: FanHunt;
  /** How many hunts are being played here. */
  count: number;
  fix: GeoFix | null;
  onOpen: () => void;
}) {
  const next = nextSpot(h, fix);
  const away = fix && next ? distanceLabel(distanceMeters(fix, next)) : null;
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={{ scale: 0.93 }}
      onClick={onOpen}
      aria-label={`Open the hunt map${count > 1 ? `, ${count} hunts here` : ""}${away ? `. Next spot ${away} away` : ""}`}
      style={{ bottom: "max(16px, var(--ar-safe-bottom))" }}
      className="absolute right-3 z-30 flex w-[76px] flex-col items-center gap-1.5 [text-shadow:0_1px_4px_rgb(0_0_0/0.8)]"
    >
      <span className="relative flex size-14 items-center justify-center rounded-full border-2 border-white bg-[#ffb629] text-[#3a2208] shadow-lg">
        <MapIcon size={25} strokeWidth={2.2} aria-hidden />
        {count > 1 && (
          <span className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-[#3a2208] text-[12px] font-bold text-white [text-shadow:none]">
            {count}
          </span>
        )}
      </span>
      <span className="text-[12px] leading-tight font-bold text-white">
        Hunt map
        {away && <span className="block font-semibold tabular-nums">{away}</span>}
      </span>
    </motion.button>
  );
}

/** A piece just taken, while the map is away: it flies into the puzzle here instead. */
export function HuntPieceTaken({ hunt: h, fresh }: { hunt: FanHunt; fresh: number }) {
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      style={{ bottom: "max(20px, var(--ar-safe-bottom))" }}
      className="absolute inset-x-0 z-30 mx-auto flex w-fit items-center gap-4 rounded-[22px] bg-[#0b130e]/85 p-3 pr-5 shadow-lg"
    >
      <span className="w-[104px]">
        <PuzzleBoard
          cover={h.coverImage}
          found={foundPieces(h, fresh)}
          current={null}
          fresh={fresh}
        />
      </span>
      <span className="text-[16px] font-bold text-white">
        Piece {fresh + 1} obtained
        <span className="block text-[13px] font-semibold text-white/75">
          {foundPieces(h, fresh).filter(Boolean).length} of {h.spots.length}
        </span>
      </span>
    </motion.div>
  );
}

/** How many pieces so far, where the radar is outside a hunt. Opens the puzzle. */
export function HuntCount({
  hunt: h,
  fresh,
  onOpen,
}: {
  hunt: FanHunt;
  fresh: number | null;
  onOpen: () => void;
}) {
  const done = foundPieces(h, fresh).filter(Boolean).length;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${done} of ${h.spots.length} pieces found. Open your puzzle.`}
      className="ar-glass text-ar-text pointer-events-auto flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold tabular-nums max-[374px]:mt-11"
    >
      <Puzzle size={15} strokeWidth={2.4} className="text-[#ffb629]" aria-hidden />
      {done} / {h.spots.length}
    </button>
  );
}

/** The puzzle, large. */
export function HuntPuzzle({
  hunt: h,
  fix,
  open,
  onClose,
}: {
  hunt: FanHunt;
  fix: GeoFix | null;
  open: boolean;
  onClose: () => void;
}) {
  const next = nextSpot(h, fix);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`Your puzzle in ${h.title}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          onKeyDown={(e) => e.key === "Escape" && onClose()}
          className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/85 px-5"
        >
          <PuzzleBoard
            cover={h.coverImage}
            found={h.spots.map((s) => s.done)}
            current={next ? next.position - 1 : null}
            numbers
            className="max-w-[440px]"
          />
          <p className="text-[14px] font-semibold text-white">
            {h.title}: {h.progress.done} of {h.spots.length} pieces
          </p>
          <button
            type="button"
            autoFocus
            aria-label="Close"
            className="ar-glass text-ar-text flex size-11 items-center justify-center rounded-full"
          >
            <X size={20} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
