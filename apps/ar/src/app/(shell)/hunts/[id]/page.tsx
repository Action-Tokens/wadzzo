"use client";

import {
  Camera,
  Check,
  Footprints,
  Gift,
  Lock,
  Navigation,
  Play,
  Share2,
  Trophy,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { distanceMeters } from "@wadzzo/ar-core/ar/geo";
import { cn } from "@wadzzo/ui/lib/cn";

import { PinImage } from "~/components/brand/PinImage";
import { ClaimToWallet } from "~/components/claim/ClaimToWallet";
import { PaperMap } from "~/components/hunts/PaperMap";
import { PuzzleBoard } from "~/components/hunts/PuzzleBoard";
import { AppShell, ScreenHeader } from "~/components/shell/AppShell";
import { ArButton, ArLinkButton } from "~/components/ui/ArButton";
import { Skeleton } from "~/components/ui/Skeleton";
import { distanceLabel, insideHunt, nextSpot, useFollowHunt, type FanHunt } from "~/lib/ar/hunts";
import { shareLink } from "~/lib/ar/share-link";
import { useAuth } from "~/lib/ar/store";
import { useGeolocation } from "~/lib/ar/useGeolocation";
import { useQueryParams, useRouter } from "~/lib/navigation";
import { api } from "~/utils/api";

/**
 * ── /hunts/[id] ───────────────────────────────────────────────────────────
 *
 * A treasure hunt (docs/hunts): its paper map with your progress on it, the puzzle you are
 * filling, and the one thing to do next: start, go to the next spot, or claim the reward.
 * Anyone can look; starting needs a sign-in. Spots are collected in the camera view.
 */
export default function HuntScreen() {
  const { query } = useQueryParams();
  const id = typeof query.id === "string" ? query.id : "";
  const hunt = api.hunts.get.useQuery({ id }, { enabled: Boolean(id), retry: false });

  return (
    <AppShell tabs={false}>
      {hunt.data ? (
        <Hunt hunt={hunt.data} />
      ) : (
        <div className="flex h-full flex-col">
          <ScreenHeader back eyebrow="Treasure hunt" title="" />
          {hunt.isError ? (
            <div className="px-5 py-14 text-center">
              <p className="text-ar-text text-[15px] font-semibold">This hunt isn&rsquo;t here</p>
              <p className="text-ar-dim mt-1 text-[13px]">It may have ended.</p>
              <ArLinkButton href="/hunts" className="mt-4">
                See all hunts
              </ArLinkButton>
            </div>
          ) : (
            <div className="px-5">
              <Skeleton className="mx-auto aspect-[1062/1800] w-full max-w-[360px] rounded-2xl" />
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}

function Hunt({ hunt: h }: { hunt: FanHunt }) {
  const requireAuth = useAuth((s) => s.requireAuth);
  const follow = useFollowHunt((s) => s.follow);
  const utils = api.useUtils();
  const router = useRouter();
  const { fix } = useGeolocation();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const joined = Boolean(h.run);

  // The hunt opened last is the one the camera view shows.
  useEffect(() => {
    if (joined) follow(h.id);
  }, [joined, h.id, follow]);

  const start = api.hunts.start.useMutation({
    onSuccess: (next) => {
      utils.hunts.get.setData({ id: h.id }, next);
      void utils.hunts.nearby.invalidate();
      void utils.hunts.mine.invalidate();
      // Standing in it already: straight to the camera and the treasure map.
      if (fix && insideHunt(next, fix)) {
        follow(next.id);
        void router.push("/ar");
      }
    },
    onError: (e) => setError(e.message),
  });
  const claim = api.hunts.claimReward.useMutation({
    onSuccess: () => void utils.hunts.invalidate(),
    onError: (e) => setError(e.message),
  });

  const { done, total, complete } = h.progress;
  const next = nextSpot(h, fix);
  const reward = h.reward;
  const here = fix ? insideHunt(h, fix) : false;
  const directions = next?.pinId ? `/directions/${next.pinId}?mode=walk` : null;

  let actions: ReactNode = null;
  if (complete) {
    actions =
      reward?.claimed && reward.pinId ? (
        <ClaimToWallet pinId={reward.pinId} label="Send it to my wallet" />
      ) : reward && !reward.claimed && reward.remaining > 0 && !h.ended ? (
        <ArButton
          block
          size="lg"
          variant="primary"
          icon={Trophy}
          busy={claim.isPending}
          onClick={() => {
            setError(null);
            claim.mutate({ id: h.id });
          }}
        >
          Claim your reward
        </ArButton>
      ) : (
        <p className="text-ar-green-hot flex items-center justify-center gap-2 py-2 text-[14px] font-semibold">
          <Check size={16} strokeWidth={3} /> You finished this hunt
        </p>
      );
  } else if (!h.ended) {
    actions = joined ? (
      <div className="flex gap-2">
        <ArLinkButton
          href={next?.pinId ? `/ar?target=${next.pinId}` : "/ar"}
          block
          size="lg"
          variant={here ? "primary" : "outline"}
          icon={Camera}
        >
          Open camera
        </ArLinkButton>
        {directions && (
          <ArLinkButton
            href={directions}
            block
            size="lg"
            variant={here ? "outline" : "primary"}
            icon={Navigation}
          >
            Directions
          </ArLinkButton>
        )}
      </div>
    ) : (
      <div className="flex gap-2">
        <ArButton
          block
          size="lg"
          variant="primary"
          icon={Play}
          busy={start.isPending}
          onClick={() => {
            setError(null);
            if (requireAuth("hunt")) start.mutate({ id: h.id });
          }}
        >
          Start hunt
        </ArButton>
        {directions && (
          <ArLinkButton href={directions} block size="lg" variant="outline" icon={Navigation}>
            Directions
          </ArLinkButton>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <ScreenHeader
        back
        eyebrow={h.brand.name}
        title={h.title}
        trailing={
          <button
            type="button"
            aria-label="Share this hunt"
            onClick={() =>
              void shareLink(h.title, window.location.href).then((r) => setCopied(r === "copied"))
            }
            className="ar-glass text-ar-text flex size-10 items-center justify-center rounded-full"
          >
            {copied ? <Check size={16} /> : <Share2 size={15} />}
          </button>
        }
      />
      <div className="ar-scroll flex-1 space-y-5 px-5 pb-6">
        {h.ended && !complete && (
          <p
            role="status"
            className="rounded-ar border-ar-line bg-ar-surface text-ar-text border px-4 py-3 text-[13px]"
          >
            This hunt has ended. You keep the pieces you found.
          </p>
        )}

        <PaperMap hunt={h} className="mx-auto max-w-[360px] rounded-2xl shadow-lg" />

        <p className="font-hud text-ar-dim text-center text-[12px] font-semibold tabular-nums">
          {total} spots · {distanceLabel(h.distanceMetres)} · about {h.estMinutes} min walk
        </p>
        {h.description && (
          <p className="text-ar-dim text-[13.5px] leading-relaxed whitespace-pre-line">
            {h.description}
          </p>
        )}

        <section>
          <SectionTitle>
            Your puzzle
            <span className="text-ar-faint ml-auto tabular-nums">
              {done} of {total}
            </span>
          </SectionTitle>
          <PuzzleBoard
            cover={h.coverImage}
            found={h.spots.map((s) => s.done)}
            current={joined && !h.ended && next ? next.position - 1 : null}
            numbers
          />
          {!joined && !h.ended && (
            <p className="text-ar-dim mt-2 text-[12.5px]">
              Every spot you find gives you one piece of this picture.
            </p>
          )}
        </section>

        {reward && <Reward reward={reward} />}

        <section>
          <SectionTitle>
            <Footprints size={12} /> Spots
          </SectionTitle>
          <ol className="space-y-2">
            {h.spots.map((s) => {
              const isNext = s === next && !h.ended;
              return (
                <li
                  key={s.position}
                  className={cn(
                    "rounded-ar flex items-center gap-3 border p-2",
                    isNext ? "border-ar-green/50 bg-ar-green/10" : "border-white/5 bg-white/[0.02]",
                  )}
                >
                  <span
                    className={cn(
                      "font-hud flex size-[30px] shrink-0 items-center justify-center rounded-full text-[12px] font-bold",
                      s.done
                        ? "bg-[#1f8a3b] text-white"
                        : isNext
                          ? "bg-[#fff4d6] text-[#4a2b12]"
                          : "text-ar-text bg-white/15",
                    )}
                  >
                    {s.done ? <Check size={14} strokeWidth={3} /> : s.position}
                  </span>
                  <PinImage
                    src={s.imageUrl}
                    alt=""
                    className="size-11 shrink-0 rounded-full object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-ar-text truncate text-[13.5px] font-semibold">{s.title}</p>
                    <p
                      className={cn(
                        "text-[12px]",
                        s.done ? "text-ar-green-hot" : "text-ar-dim",
                        isNext || (!s.done && !s.lockReason) ? "leading-snug" : "truncate",
                      )}
                    >
                      {s.done ? (
                        "Found"
                      ) : s.unavailable ? (
                        "No longer available"
                      ) : isNext || !s.lockReason ? (
                        // Any order: every spot not found is open, so its clue shows.
                        s.clue
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Lock size={10} /> {s.lockReason}
                        </span>
                      )}
                    </p>
                  </div>
                  {fix && !s.done && (
                    <span className="font-hud text-ar-faint shrink-0 text-[10.5px] font-semibold tabular-nums">
                      {distanceLabel(distanceMeters(fix, s))}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {actions && (
        <div
          className="border-ar-line bg-ar-surface border-t px-5 pt-3"
          style={{ paddingBottom: "max(14px, var(--ar-safe-bottom))" }}
        >
          {error && (
            <p role="alert" className="text-ar-danger mb-2 text-[12.5px]">
              {error}
            </p>
          )}
          {actions}
          {!complete && (
            <p className="text-ar-dim mt-2 text-center text-[11.5px]">
              Look up as you walk, and only go where it is open and safe.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="font-hud text-ar-text mb-2 flex items-center gap-1.5 text-[13px] font-semibold">
      {children}
    </h2>
  );
}

function Reward({ reward: r }: { reward: NonNullable<FanHunt["reward"]> }) {
  const [broken, setBroken] = useState(false);
  return (
    <section className="ar-bevel rounded-ar flex items-center gap-3 p-3">
      <div className="bg-ar-green/10 flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-[12px]">
        {r.thumbnail && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={r.thumbnail}
            alt=""
            className="size-full object-cover"
            onError={() => setBroken(true)}
          />
        ) : (
          <Gift size={22} className="text-ar-green-hot" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-ar-text truncate text-[14px] font-semibold">{r.name}</p>
        <p className="text-ar-dim text-[12px]">
          {r.claimed
            ? "You won this. It's yours to keep."
            : r.remaining > 0
              ? `Finish the puzzle to win it. ${r.remaining} of ${r.limit} left.`
              : "All of these rewards are gone. You can still finish the puzzle."}
        </p>
      </div>
    </section>
  );
}
