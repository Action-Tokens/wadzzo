"use client";

import { Check, Gift, MapPin, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { distanceMeters } from "@wadzzo/ar-core/ar/geo";
import type { GeoFix } from "@wadzzo/ar-core/ar/types";
import { cn } from "@wadzzo/ui/lib/cn";

import { Skeleton } from "~/components/ui/Skeleton";
import { distanceLabel, MODE_VERB, type FanHunt } from "~/lib/ar/hunts";

import { PaperMap } from "./PaperMap";
import { PuzzleBoard } from "./PuzzleBoard";

/** A hunt in a list: its paper map, what it takes, how far the start is and your puzzle so far. */
export function HuntCard({ hunt: h, fix }: { hunt: FanHunt; fix?: GeoFix | null }) {
  const { done, total, complete } = h.progress;
  const start = h.map?.start ?? h.spots[0];
  const away = fix && start ? distanceMeters(fix, start) : null;

  return (
    <Link
      href={`/hunts/${h.id}`}
      className="ar-bevel rounded-ar-lg flex gap-3 p-3 transition-transform active:scale-[0.99]"
    >
      <PaperMap hunt={h} className="w-[92px] shrink-0 self-start rounded-xl" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap gap-1.5">
          {h.ended ? (
            <Badge>Ended</Badge>
          ) : complete ? (
            <Badge good>
              <Check size={10} strokeWidth={3} /> Finished
            </Badge>
          ) : (
            h.run && (
              <Badge good>
                {done} of {total} found
              </Badge>
            )
          )}
          {!h.ended && h.reward && !h.reward.claimed && h.reward.remaining > 0 && (
            <Badge>
              <Gift size={10} className="text-ar-green-hot" /> Reward
            </Badge>
          )}
        </div>
        <p className="text-ar-text mt-1.5 line-clamp-2 text-[15px] leading-snug font-semibold">
          {h.title}
        </p>
        <p className="text-ar-dim truncate text-[12px]">{h.brand.name}</p>
        <p className="font-hud text-ar-dim mt-1.5 text-[11px] font-semibold tabular-nums">
          {total} spots · {distanceLabel(h.distanceMetres)} · ~{h.estMinutes} min{" "}
          {MODE_VERB[h.mode] ?? ""}
        </p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div className="font-hud text-ar-faint space-y-1 text-[10.5px] font-semibold">
            {away !== null && (
              <p className="flex items-center gap-1">
                <MapPin size={11} /> Starts {distanceLabel(away)} away
              </p>
            )}
            {h.runners > 0 && (
              <p className="flex items-center gap-1 tabular-nums">
                <Users size={11} /> {h.runners} joined
              </p>
            )}
          </div>
          {h.run && (
            <PuzzleBoard
              cover={h.coverImage}
              found={h.spots.map((s) => s.done)}
              className="w-[74px] shrink-0"
            />
          )}
        </div>
      </div>
    </Link>
  );
}

export function HuntCardSkeleton() {
  return (
    <div className="ar-bevel rounded-ar-lg flex gap-3 p-3">
      <Skeleton className="h-[156px] w-[92px] rounded-xl" />
      <div className="flex-1 space-y-2 pt-6">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </div>
  );
}

function Badge({ children, good = false }: { children: ReactNode; good?: boolean }) {
  return (
    <span
      className={cn(
        "font-hud flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-bold tracking-[0.08em] uppercase",
        good
          ? "border-ar-green/60 bg-ar-green/15 text-ar-green-hot"
          : "border-ar-line bg-ar-surface/80 text-ar-text",
      )}
    >
      {children}
    </span>
  );
}
