"use client";

import { useMemo } from "react";

import { cutPuzzle, piecePath, PUZZLE_HEIGHT, PUZZLE_WIDTH } from "@wadzzo/geo/puzzle";
import { cn } from "@wadzzo/ui/lib/cn";

/** How the cover will be cut: one numbered piece per spot. */
export function PuzzlePreview({
  cover,
  pieces: n,
  className,
}: {
  cover: string | null;
  pieces: number;
  className?: string;
}) {
  const { pieces } = useMemo(() => cutPuzzle(n), [n]);
  return (
    <svg
      viewBox={`0 0 ${PUZZLE_WIDTH} ${PUZZLE_HEIGHT}`}
      className={cn("bg-surface-2 w-full rounded-xl", className)}
      role="img"
      aria-label={`The cover cut into ${pieces.length} pieces`}
    >
      {cover && (
        <image
          href={cover}
          width={PUZZLE_WIDTH}
          height={PUZZLE_HEIGHT}
          preserveAspectRatio="xMidYMid slice"
        />
      )}
      {pieces.map((p) => {
        const r = Math.min(15, p.size * 0.2);
        return (
          <g key={p.index}>
            <path
              d={piecePath(p)}
              fill="none"
              stroke={cover ? "white" : "currentColor"}
              strokeOpacity={cover ? 0.9 : 0.35}
              strokeWidth={2}
            />
            <circle cx={p.centre[0]} cy={p.centre[1]} r={r} fill="#07344a" fillOpacity={0.85} />
            <text
              x={p.centre[0]}
              y={p.centre[1]}
              dy="0.35em"
              textAnchor="middle"
              fontSize={r * 1.15}
              fontWeight={700}
              fill="white"
            >
              {p.index + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
