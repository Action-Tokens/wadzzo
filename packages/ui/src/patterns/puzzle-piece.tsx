"use client";

import { useId, type ReactNode } from "react";

import { cn } from "../lib/cn";

/** What it needs of a piece cut by `cutPuzzle` (`@wadzzo/geo/puzzle`). */
export type PieceShape = {
  /** Its edge as points on the whole picture. */
  outline: [number, number][];
  /** The box around it, tabs included. */
  box: { x: number; y: number; w: number; h: number };
  /** The middle of its cell (tabs left out): where the badge goes. */
  centre: [number, number];
};

/**
 * One piece of a hunt's puzzle, cut from its picture: how a spot shows on a map (docs/hunts).
 * The picture is the hunt's cover, or the brand's own picture until there is a cover. A badge
 * (the spot's number) sits in the middle.
 */
export function PuzzlePieceMark({
  piece,
  image,
  size = 44,
  badge,
  badgeClassName,
  dimmed,
  className,
  pictureWidth = 400,
  pictureHeight = 300,
}: {
  piece: PieceShape;
  image: string | null;
  /** The longer side, in pixels. */
  size?: number;
  badge?: ReactNode;
  badgeClassName?: string;
  /** Not found yet: drawn faded. */
  dimmed?: boolean;
  className?: string;
  pictureWidth?: number;
  pictureHeight?: number;
}) {
  const clip = useId().replace(/:/g, "");
  const { x, y, w, h } = piece.box;
  const pad = Math.max(w, h) * 0.06;
  const scale = size / (Math.max(w, h) + pad * 2);
  const d = `M${piece.outline.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join("L")}Z`;
  return (
    <span
      className={cn("relative inline-block drop-shadow-md", dimmed && "opacity-60", className)}
      style={{ width: (w + pad * 2) * scale, height: (h + pad * 2) * scale }}
    >
      <svg
        viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`}
        className="absolute inset-0 size-full overflow-visible"
        aria-hidden
      >
        <defs>
          <clipPath id={clip}>
            <path d={d} />
          </clipPath>
        </defs>
        <path d={d} fill="#f3dfb0" />
        {image && (
          <image
            href={image}
            width={pictureWidth}
            height={pictureHeight}
            preserveAspectRatio="xMidYMid slice"
            clipPath={`url(#${clip})`}
          />
        )}
        <path
          d={d}
          fill="none"
          stroke="white"
          strokeWidth={Math.max(w, h) * 0.05}
          strokeLinejoin="round"
        />
      </svg>
      {badge !== undefined && (
        <span
          className={cn(
            "font-hud absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#07344a] text-[10px] font-bold text-white",
            badgeClassName,
          )}
          style={{
            left: (piece.centre[0] - x + pad) * scale,
            top: (piece.centre[1] - y + pad) * scale,
          }}
        >
          {badge}
        </span>
      )}
    </span>
  );
}
