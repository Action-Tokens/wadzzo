"use client";

import { useEffect, useMemo, useRef } from "react";

import { PAPER_HEIGHT, PAPER_WIDTH, paperLayout, type PaperPoint } from "@wadzzo/geo/hunt-paper";
import { cn } from "@wadzzo/ui/lib/cn";

import { nextSpot, type FanHunt } from "~/lib/ar/hunts";

/**
 * The hunt's paper map (docs/hunts): the brand's saved picture, with the fan's own progress drawn
 * on top of it: the way walked in green, a tick on each spot found and a ring on the next one.
 * With `you`, the fan too: an arrow the way `heading` says they look, in the circle they may be in.
 */
export function PaperMap({
  hunt: h,
  className,
  you,
  heading,
}: {
  hunt: FanHunt;
  className?: string;
  you?: { lat: number; lng: number; accuracy: number } | null;
  heading?: () => number | null;
}) {
  const layout = useMemo(
    () => (h.map ? paperLayout({ ...h.map, spots: h.spots }) : null),
    [h.map, h.spots],
  );
  if (!h.mapImage) return null;
  const next = h.run && !h.ended ? nextSpot(h) : null;
  const at = ([x, y]: PaperPoint): PaperPoint => [x * PAPER_WIDTH, y * PAPER_HEIGHT];
  const ring = next && layout ? at(layout.spots[next.position - 1]!) : null;

  return (
    <div
      className={cn("relative w-full overflow-hidden", className)}
      style={{ aspectRatio: `${PAPER_WIDTH} / ${PAPER_HEIGHT}` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={h.mapImage}
        alt={`The treasure map of ${h.title}: ${h.spots.length} spots, ${h.progress.done} found`}
        className="size-full object-cover"
      />
      {layout && (
        <svg
          viewBox={`0 0 ${PAPER_WIDTH} ${PAPER_HEIGHT}`}
          className="absolute inset-0 size-full"
          aria-hidden
        >
          {h.spots.map(
            (s, i) =>
              s.done && (
                <polyline
                  key={`way-${s.position}`}
                  points={layout.lines[i]!.map((p) => at(p).join(",")).join(" ")}
                  fill="none"
                  stroke="#1f8a3b"
                  strokeWidth={11}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ),
          )}
          {h.spots.map((s, i) => {
            if (!s.done) return null;
            const [x, y] = at(layout.spots[i]!);
            return (
              <g key={s.position} transform={`translate(${x} ${y})`}>
                <circle r={33} fill="#1f8a3b" stroke="#fff8e0" strokeWidth={6} />
                <path
                  d="M-14 1L-4 12L15 -11"
                  fill="none"
                  stroke="#fff"
                  strokeWidth={8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}
          {ring && (
            <circle cx={ring[0]} cy={ring[1]} r={48} fill="none" stroke="#e0761a" strokeWidth={9}>
              <animate attributeName="r" values="44;56;44" dur="2.4s" repeatCount="indefinite" />
            </circle>
          )}
          {you && (
            <You
              at={at(layout.place(you))}
              reach={you.accuracy * layout.perMetre * PAPER_WIDTH}
              heading={heading}
            />
          )}
        </svg>
      )}
    </div>
  );
}

/** Kept this far inside the paper, so a fan beyond its edge still sees which side they're on. */
const EDGE = 60;
/** A circle smaller than the arrow says nothing. */
const SMALLEST_REACH = 60;

function You({
  at: [x, y],
  reach,
  heading,
}: {
  at: PaperPoint;
  reach: number;
  heading?: () => number | null;
}) {
  const arrow = useRef<SVGPathElement>(null);
  // Turned straight on the element: the phone turns all the time, and nothing else has to redraw.
  useEffect(() => {
    if (!heading) return;
    const turn = () => {
      const h = heading();
      arrow.current?.setAttribute("visibility", h === null ? "hidden" : "visible");
      if (h !== null) arrow.current?.setAttribute("transform", `rotate(${h.toFixed(0)})`);
    };
    turn();
    const id = setInterval(turn, 100);
    return () => clearInterval(id);
  }, [heading]);

  const inX = Math.min(PAPER_WIDTH - EDGE, Math.max(EDGE, x));
  const inY = Math.min(PAPER_HEIGHT - EDGE, Math.max(EDGE, y));
  const outside = inX !== x || inY !== y;
  return (
    <g transform={`translate(${inX} ${inY})`} opacity={outside ? 0.7 : 1}>
      {!outside && reach > SMALLEST_REACH && (
        <circle
          r={Math.min(reach, PAPER_WIDTH / 2)}
          fill="#1668e3"
          fillOpacity={0.14}
          stroke="#1668e3"
          strokeOpacity={0.4}
          strokeWidth={3}
        />
      )}
      <path
        ref={arrow}
        visibility="hidden"
        d="M0 -88L38 -12H-38Z"
        fill="#1668e3"
        stroke="#fff"
        strokeWidth={7}
        strokeLinejoin="round"
      />
      <circle r={28} fill="#1668e3" stroke="#fff" strokeWidth={9} />
    </g>
  );
}
