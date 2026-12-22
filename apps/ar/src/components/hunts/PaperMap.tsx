"use client";

import { useMemo } from "react";

import { PAPER_HEIGHT, PAPER_WIDTH, paperLayout, type PaperPoint } from "@wadzzo/geo/hunt-paper";
import { cn } from "@wadzzo/ui/lib/cn";

import { nextSpot, type FanHunt } from "~/lib/ar/hunts";

/**
 * The hunt's paper map (docs/hunts): the brand's saved picture, with the fan's own progress drawn
 * on top of it: the way walked in green, a tick on each spot found and a ring on the next one.
 */
export function PaperMap({ hunt: h, className }: { hunt: FanHunt; className?: string }) {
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
        </svg>
      )}
    </div>
  );
}
