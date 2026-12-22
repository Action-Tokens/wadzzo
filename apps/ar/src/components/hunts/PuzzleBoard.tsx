"use client";

import { motion } from "framer-motion";
import { useId, useMemo } from "react";

import { cutPuzzle, piecePath, PUZZLE_HEIGHT, PUZZLE_WIDTH } from "@wadzzo/geo/puzzle";
import { cn } from "@wadzzo/ui/lib/cn";

/** Room around the picture for the outlines. */
const EDGE = 5;

/**
 * The hunt's cover as a jigsaw, one piece per spot (docs/hunts): pieces found are in colour, the
 * missing ones faint and the one to find next outlined. `fresh` is a piece just found: it flies
 * in from the middle of the screen and snaps into place.
 */
export function PuzzleBoard({
  cover,
  found,
  current = null,
  fresh = null,
  numbers = false,
  className,
}: {
  cover: string | null;
  /** One per piece, in order. */
  found: boolean[];
  current?: number | null;
  fresh?: number | null;
  /** Number the missing pieces (the big view; the corner is too small). */
  numbers?: boolean;
  className?: string;
}) {
  const id = useId();
  const { pieces } = useMemo(() => cutPuzzle(found.length), [found.length]);
  const total = found.filter(Boolean).length;
  const picture = (extra?: { opacity: number }) =>
    cover ? (
      <image
        href={cover}
        width={PUZZLE_WIDTH}
        height={PUZZLE_HEIGHT}
        preserveAspectRatio="xMidYMid slice"
        {...extra}
      />
    ) : (
      <rect width={PUZZLE_WIDTH} height={PUZZLE_HEIGHT} fill="#e0b04c" {...extra} />
    );

  return (
    <svg
      viewBox={`${-EDGE} ${-EDGE} ${PUZZLE_WIDTH + EDGE * 2} ${PUZZLE_HEIGHT + EDGE * 2}`}
      className={cn("w-full overflow-visible", className)}
      role="img"
      aria-label={`Puzzle: ${total} of ${found.length} pieces`}
    >
      <defs>
        {pieces.map((p) => (
          <clipPath key={p.index} id={`${id}-${p.index}`}>
            <path d={piecePath(p)} />
          </clipPath>
        ))}
      </defs>
      <rect width={PUZZLE_WIDTH} height={PUZZLE_HEIGHT} rx={4} fill="#0b1712" fillOpacity={0.72} />
      {picture({ opacity: 0.16 })}
      {pieces.map((p) => (
        <path
          key={p.index}
          d={piecePath(p)}
          fill="none"
          stroke="#fff"
          strokeOpacity={0.35}
          strokeWidth={1.5}
        />
      ))}
      {numbers &&
        pieces.map(
          (p) =>
            !found[p.index] && (
              <text
                key={p.index}
                x={p.centre[0]}
                y={p.centre[1]}
                dy="0.35em"
                textAnchor="middle"
                fontSize={Math.min(30, p.size * 0.32)}
                fontWeight={700}
                fill="#fff"
                fillOpacity={p.index === current ? 1 : 0.6}
              >
                {p.index + 1}
              </text>
            ),
        )}
      {pieces.map(
        (p) =>
          found[p.index] && (
            <motion.g
              key={p.index}
              style={{ transformOrigin: `${p.centre[0]}px ${p.centre[1]}px` }}
              initial={
                p.index === fresh ? { x: -520, y: -900, scale: 4, rotate: -25, opacity: 0 } : false
              }
              animate={{ x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }}
              transition={{ duration: 1.1, ease: [0.2, 0.7, 0.2, 1] }}
            >
              <g clipPath={`url(#${id}-${p.index})`}>{picture()}</g>
              <path
                d={piecePath(p)}
                fill="none"
                stroke="#fff"
                strokeOpacity={0.7}
                strokeWidth={2}
              />
            </motion.g>
          ),
      )}
      {current !== null && pieces[current] && !found[current] && (
        <path d={piecePath(pieces[current])} fill="none" stroke="#ffb629" strokeWidth={6} />
      )}
    </svg>
  );
}
