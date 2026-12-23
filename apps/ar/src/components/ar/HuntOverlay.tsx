"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Navigation, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { distanceMeters } from "@wadzzo/ar-core/ar/geo";
import type { GeoFix } from "@wadzzo/ar-core/ar/types";

import { PuzzleBoard } from "~/components/hunts/PuzzleBoard";
import { distanceLabel, nextSpot, type FanHunt } from "~/lib/ar/hunts";

/**
 * The hunt being played, over the camera view (docs/hunts): the clue to the next spot at the
 * top, and at the bottom right the puzzle filling up in order. `fresh` is a piece just taken:
 * it flies into its place. Tapping the puzzle opens it large.
 */
export function HuntOverlay({
  hunt: h,
  fix,
  fresh,
}: {
  hunt: FanHunt;
  fix: GeoFix | null;
  /** 0-based, while its piece is flying in. */
  fresh: number | null;
}) {
  const [big, setBig] = useState(false);
  // In any order, the nearest spot not found yet.
  const next = nextSpot(h, fix);
  // The piece just taken counts as found at once, even if the new progress is still loading.
  const found = h.spots.map((s, i) => s.done || i === fresh);
  const done = found.filter(Boolean).length;
  const current = next ? next.position - 1 : null;

  return (
    <>
      {next && fresh === null && (
        <div
          className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4"
          style={{ top: "calc(var(--ar-top-inset) + 112px)" }}
        >
          <motion.div
            key={next.position}
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="ar-glass pointer-events-auto flex w-full max-w-[23rem] items-center gap-3 rounded-2xl py-2.5 pr-2.5 pl-4"
          >
            <div className="min-w-0 flex-1" aria-live="polite">
              <p className="text-ar-green-hot text-[11.5px] font-semibold tabular-nums">
                Spot {next.position} of {h.spots.length}
                {fix && ` · ${distanceLabel(distanceMeters(fix, next))} away`}
              </p>
              <p className="text-ar-text text-[14px] leading-snug font-medium">
                {next.unavailable ? "This spot is no longer available." : next.clue}
              </p>
            </div>
            {next.pinId && !next.unavailable && (
              <Link
                href={`/directions/${next.pinId}`}
                aria-label={`Directions to spot ${next.position}`}
                className="bg-ar-green flex size-10 shrink-0 items-center justify-center rounded-full text-black"
              >
                <Navigation size={17} strokeWidth={2.4} />
              </Link>
            )}
          </motion.div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setBig(true)}
        aria-label={`Your puzzle: ${done} of ${h.spots.length} pieces. Open it large.`}
        className="absolute right-4 z-40 w-[112px] rounded-lg"
        style={{ bottom: "calc(max(20px, var(--ar-safe-bottom)) + 92px)" }}
      >
        <PuzzleBoard cover={h.coverImage} found={found} current={current} fresh={fresh} />
        <span className="mt-1 block text-center text-[12px] font-semibold text-white tabular-nums [text-shadow:0_1px_3px_#000]">
          {done} of {h.spots.length}
        </span>
      </button>

      <AnimatePresence>
        {big && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Your puzzle in ${h.title}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setBig(false)}
            onKeyDown={(e) => e.key === "Escape" && setBig(false)}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/85 px-5"
          >
            <PuzzleBoard
              cover={h.coverImage}
              found={found}
              current={current}
              numbers
              className="max-w-[440px]"
            />
            <p className="text-[14px] font-semibold text-white">
              {h.title}: {done} of {h.spots.length} pieces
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
    </>
  );
}
