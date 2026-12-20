"use client";

import { motion } from "framer-motion";
import { BadgeCheck, ChevronLeft, Share2, X } from "lucide-react";
import { useQueryParams, useRouter } from "~/lib/navigation";
import { useCallback, useMemo, useState } from "react";

import { BrandAvatar } from "~/components/brand/BrandAvatar";
import { BrandDropsMap, ExpandMapButton, NoBrandDrops } from "~/components/brand/BrandDropsMap";
import { BrandLayerSheetButton } from "~/components/brand/BrandLayerSheet";
import { PinSheet } from "~/components/map/PinSheet";
import type { ArPin, TravelMode } from "@wadzzo/ar-core/ar/types";
import { useBrandLayers } from "~/lib/ar/brand-layers";
import { useGeolocation } from "~/lib/ar/useGeolocation";
import { HoloCard } from "~/components/cards/HoloCard";
import { AppShell } from "~/components/shell/AppShell";
import { CardSkeleton, Skeleton, SkeletonText, StatRowSkeleton } from "~/components/ui/Skeleton";
import { ArButton, ArLinkButton } from "~/components/ui/ArButton";
import { StatBlock } from "~/components/ui/Badges";
import { SegmentedTabs } from "~/components/ui/SegmentedTabs";
import { useAuth } from "~/lib/ar/store";
import { useBrandPinsQuery, useBrandsQuery, useToggleFollow } from "~/lib/ar/usePins";

const compact = (n: number) =>
  n >= 1_000 ? `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n);

type Tab = "live" | "yours";

/**
 * How many cards the drops grid is willing to mount at once.
 *
 * `HoloCard` is expensive per instance in a way the markup doesn't advertise:
 * each one establishes its own compositing layer (`perspective` +
 * `preserve-3d` + a transform that is never `none`, even at rest) and stacks
 * three `mix-blend-mode` foil layers over its art. Fine for a dozen. The
 * Wadzzo brand account has 102 live drops, and mounting all of them put ~400
 * blended layers, 309 images and 8k DOM nodes on a single page — enough to
 * exhaust the GPU memory budget on iOS Safari, which kills the tab outright
 * rather than degrading. Capping the mounted set bounds that cost regardless
 * of how many drops a brand runs.
 */
const PAGE_SIZE = 24;

/**
 * ── /brands/[id] ───────────────────────────────────────────────────────────
 *
 * A brand's page, split into what they have out right now and what you've
 * already taken from them. Those are genuinely different questions — one is
 * "where do I go next", the other is "what have I got" — and merging them
 * into one grid makes both harder to answer.
 */
export default function BrandDetail() {
  const router = useRouter();
  const { query: urlQuery, ready: urlReady } = useQueryParams();
  const id = typeof urlQuery.id === "string" ? urlQuery.id : null;

  const { brands, isLoading: brandsLoading } = useBrandsQuery();
  const {
    toggle: toggleFollow,
    pendingId: followPendingId,
    labelFor: followLabel,
    error: followError,
  } = useToggleFollow();
  const requireAuth = useAuth((s) => s.requireAuth);
  const signedIn = useAuth((s) => Boolean(s.user));

  const [tab, setTab] = useState<Tab>("live");

  const brand = useMemo(() => brands.find((b) => b.id === id) ?? null, [brands, id]);

  // The map of the brand's drops and its layer switches (docs/layers, brand pages).
  const layers = useBrandLayers(id);
  const [fullMap, setFullMap] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected: ArPin | null = layers.pins.find((p) => p.id === selectedId) ?? null;
  // For a drop's distance and directions: asked for only once the map is open full screen.
  const { fix } = useGeolocation({ enabled: fullMap });
  const openMap = useCallback((pinId: string | null) => {
    setSelectedId(pinId);
    setFullMap(true);
  }, []);
  const capture = useCallback(
    (pin: ArPin) => {
      if (!requireAuth("collect")) return;
      setSelectedId(null);
      void router.push(`/ar?target=${pin.id}`);
    },
    [requireAuth, router],
  );
  const directions = useCallback(
    (pin: ArPin, mode: TravelMode) => {
      setSelectedId(null);
      void router.push(`/directions/${pin.id}?mode=${mode}`);
    },
    [router],
  );

  // Counts for the stats. These come from the two paginated queries'
  // `total`, not from a client-side filter over every pin on the map — see
  // `useBrandPinsQuery`.
  const liveQuery = useBrandPinsQuery({
    brandId: id,
    tab: "live",
    pageSize: PAGE_SIZE,
  });
  const yoursQuery = useBrandPinsQuery({
    brandId: signedIn ? id : null,
    tab: "yours",
    pageSize: PAGE_SIZE,
  });
  // The drops list follows the layer switches: while some are off, it asks for only what's on.
  const liveShown = useBrandPinsQuery({
    brandId: layers.show ? id : null,
    tab: "live",
    pageSize: PAGE_SIZE,
    layers: layers.show,
  });
  const yoursShown = useBrandPinsQuery({
    brandId: layers.show && signedIn ? id : null,
    tab: "yours",
    pageSize: PAGE_SIZE,
    layers: layers.show,
  });
  const live = layers.show ? liveShown : liveQuery;
  const yours = layers.show ? yoursShown : yoursQuery;

  const active = tab === "live" ? live : yours;

  // Same reasoning as the card page: absence is only true once the list has
  // actually loaded.
  if (brandsLoading) {
    return (
      <AppShell>
        <div className="ar-scroll h-full" role="status" aria-label="Loading brand">
          <Skeleton className="h-[188px] w-full" rounded="rounded-none" />
          <div className="px-5">
            <Skeleton className="-mt-10 h-[76px] w-[76px]" rounded="rounded-[20px]" />
            <Skeleton rounded="rounded-full" className="mt-3 h-5 w-2/3" />
            <Skeleton rounded="rounded-full" className="mt-2 h-3 w-1/3" />
            <SkeletonText lines={2} className="mt-3.5" />
            <StatRowSkeleton count={3} />
            <Skeleton className="mt-4 h-10 w-full" rounded="rounded-full" />
          </div>
        </div>
      </AppShell>
    );
  }

  if (!brand) {
    return (
      <AppShell>
        <div className="flex h-full flex-col items-center justify-center gap-4 px-8 text-center">
          <p className="font-hud text-ar-dim text-[15px] font-bold tracking-[0.12em] uppercase">
            Brand not found
          </p>
          <ArLinkButton href="/brands" variant="primary" size="md">
            All brands
          </ArLinkButton>
        </div>
      </AppShell>
    );
  }

  const visible = active.pins;
  const remaining = active.total - visible.length;

  return (
    <AppShell>
      <div className="ar-scroll h-full">
        {/* ── Map of the brand's drops (as the app's brand page) ──── */}
        <div className="relative h-[300px] overflow-hidden">
          {!fullMap && (
            <BrandDropsMap
              pins={layers.pins}
              look={layers.look}
              overlays={layers.overlays}
              loading={layers.loading}
              full={false}
              selectedId={null}
              onSelect={openMap}
              // Clear of the top buttons, the Layers button and the avatar on the lower edge.
              padding={{ top: 96, right: 64, bottom: 96, left: 40 }}
            />
          )}
          {!layers.loading && layers.pins.length === 0 && (
            <NoBrandDrops filtered={layers.total > 0} />
          )}
          <div className="from-ar-void/60 pointer-events-none absolute inset-x-0 top-0 h-24 bg-linear-to-b to-transparent" />
          <div className="to-ar-bg pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-linear-to-b from-transparent" />
          {/* Layers: hide or show each on the map and in the drops below. */}
          <div
            className="absolute right-4 z-10"
            style={{ top: "calc(var(--ar-top-inset) + 60px)" }}
          >
            <BrandLayerSheetButton layers={layers} />
          </div>

          <div
            className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4"
            style={{ paddingTop: "calc(var(--ar-top-inset) + 14px)" }}
          >
            <button
              onClick={() => router.back()}
              aria-label="Back"
              className="ar-glass text-ar-text flex h-9 w-9 items-center justify-center rounded-full"
            >
              <ChevronLeft size={17} strokeWidth={2.4} />
            </button>
            <span className="flex-1" />
            <span className="mr-2">
              <ExpandMapButton onClick={() => openMap(null)} />
            </span>
            <button
              aria-label="Share this brand"
              onClick={() => {
                void navigator
                  .share?.({
                    title: brand.name,
                    text: brand.tagline ?? brand.bio,
                  })
                  .catch(() => undefined);
              }}
              className="ar-glass text-ar-text flex h-9 w-9 items-center justify-center rounded-full"
            >
              <Share2 size={15} strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* ── Identity ─────────────────────────────────────────────── */}
        <div className="relative -mt-11 px-5">
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 24 }}
            className="w-fit"
          >
            <BrandAvatar
              src={brand.avatarUrl}
              loading="eager"
              className="ring-ar-bg h-[84px] w-[84px] rounded-[22px] ring-[3px]"
            />
          </motion.div>

          <h1 className="text-ar-text mt-3 flex items-center gap-1.5 text-[21px] leading-tight font-semibold">
            <span className="min-w-0 truncate">{brand.name}</span>
            {brand.verified && (
              <BadgeCheck
                size={17}
                strokeWidth={2.4}
                className="text-ar-green-hot shrink-0"
                aria-label="Verified"
              />
            )}
          </h1>
          <p className="font-hud text-ar-faint mt-0.5 text-[11px] tracking-[0.14em] uppercase">
            {/* No column names a brand's place, so the separator only earns
                its space when there's actually something after it. */}
            @{brand.handle}
            {brand.region && <> &middot; {brand.region}</>}
          </p>
          {/* The tagline only: the bio is shown once, under About. */}
          {brand.tagline && (
            <p className="text-ar-dim mt-2.5 text-[13px] leading-relaxed">{brand.tagline}</p>
          )}
        </div>

        {/* ── Stats + follow ───────────────────────────────────────── */}
        <div className="rounded-ar border-ar-line mx-5 mt-4 flex items-center justify-around border bg-white/[0.03] py-3">
          <StatBlock label="Followers" value={compact(brand.followers)} />
          <span className="bg-ar-line h-8 w-px" />
          <StatBlock label="Live now" value={liveQuery.total} accent />
          <span className="bg-ar-line h-8 w-px" />
          <StatBlock label="You hold" value={yoursQuery.total} />
        </div>

        {/* A failed follow is otherwise silent — the button just returns to
            "Follow" and the user is left guessing whether they mis-tapped. */}
        {followError && (
          <div className="rounded-ar border-ar-danger/40 bg-ar-danger/10 mx-5 mt-3 border px-3.5 py-2.5">
            <p className="text-ar-danger text-[12px] leading-relaxed">{followError}</p>
          </div>
        )}

        <div className="mt-3 flex gap-2 px-5">
          <ArButton
            size="md"
            variant={brand.followed ? "outline" : "primary"}
            block
            busy={followPendingId === brand.id}
            onClick={() => {
              if (!requireAuth("follow")) return;
              toggleFollow(brand);
            }}
          >
            {followLabel(brand)}
          </ArButton>
          <ArLinkButton href="/map" size="md" variant="outline" className="shrink-0">
            On map
          </ArLinkButton>
        </div>

        {brand.followed && (
          <p className="text-ar-faint mt-2 px-5 text-[11px] leading-relaxed">
            Their private and members-only drops now show on your map.
          </p>
        )}

        {/* ── Bio ──────────────────────────────────────────────────── */}
        {brand.bio && (
          <section className="mt-6 px-5">
            <h2 className="font-hud text-ar-faint mb-2 text-[9.5px] font-semibold tracking-[0.24em] uppercase">
              About
            </h2>
            <p className="text-ar-dim text-[13px] leading-relaxed">{brand.bio}</p>
          </section>
        )}

        {/* ── Drops ────────────────────────────────────────────────── */}
        <section className="mt-6">
          <SegmentedTabs
            layoutId="brand-detail-tabs"
            value={tab}
            onChange={setTab}
            className="mx-5"
            tabs={[
              { id: "live", label: "Live drops", count: live.total },
              {
                id: "yours",
                label: "Your collectibles",
                count: yours.total,
              },
            ]}
          />

          <div className="mt-4 px-5 pb-8">
            {/* A grid still fetching its first page is not an empty grid.
                Without this the "Nothing live right now" copy flashes on every
                visit before the cards land, which reads as a brand with no
                drops rather than as loading. */}
            {active.isLoading ? (
              <div className="grid grid-cols-2 gap-3.5" role="status" aria-label="Loading drops">
                {Array.from({ length: 4 }).map((_, i) => (
                  <CardSkeleton key={i} />
                ))}
              </div>
            ) : visible.length > 0 ? (
              <>
                <div className="grid grid-cols-2 gap-3.5">
                  {visible.map((pin, i) => (
                    <HoloCard
                      key={pin.id}
                      pin={pin}
                      oneFace
                      className="tcg-card--windowed"
                      priority={i < 2}
                      onClick={() => void router.push(`/collection/${pin.id}`)}
                    />
                  ))}

                  {/* The next page lands *below* what's on screen, so its
                      placeholders go in the same grid rather than replacing
                      it — the cards you were already looking at stay put. */}
                  {active.isFetchingNextPage &&
                    Array.from({
                      length: Math.min(remaining, PAGE_SIZE),
                    }).map((_, i) => <CardSkeleton key={`next-${i}`} />)}
                </div>

                {remaining > 0 && !active.isFetchingNextPage && (
                  <div className="mt-5 flex justify-center">
                    <ArButton
                      variant="outline"
                      size="md"
                      onClick={() => void active.fetchNextPage()}
                    >
                      Show {Math.min(remaining, PAGE_SIZE)} more
                      <span className="text-ar-faint ml-1">&middot; {remaining} left</span>
                    </ArButton>
                  </div>
                )}
              </>
            ) : (
              <div className="py-12 text-center">
                <p className="font-hud text-ar-dim text-[13px] font-bold tracking-[0.14em] uppercase">
                  {layers.show
                    ? "Nothing in the layers shown"
                    : tab === "live"
                      ? "Nothing live right now"
                      : "None yet"}
                </p>
                <p className="text-ar-faint mx-auto mt-1.5 max-w-[17rem] text-[12.5px] leading-relaxed">
                  {layers.show
                    ? "Turn on more layers above to see their drops."
                    : tab === "live"
                      ? `Follow ${brand.name} and you'll see their next drop the moment it lands.`
                      : `Capture one of ${brand.name}'s pins and it'll show up here.`}
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* ── The map, full screen ─────────────────────────────────── */}
      {fullMap && (
        <div
          className="bg-ar-bg absolute inset-0 z-40"
          role="dialog"
          aria-label={`${brand.name}'s map`}
        >
          <BrandDropsMap
            pins={layers.pins}
            look={layers.look}
            overlays={layers.overlays}
            loading={layers.loading}
            full
            selectedId={selectedId}
            onSelect={setSelectedId}
            // Clear of the header, the Layers button and the tab bar.
            padding={{ top: 120, right: 72, bottom: 110, left: 48 }}
          />
          {!layers.loading && layers.pins.length === 0 && (
            <NoBrandDrops filtered={layers.total > 0} />
          )}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-10"
            style={{ paddingTop: "calc(var(--ar-top-inset) + 10px)" }}
          >
            <div className="pointer-events-auto flex items-center gap-2.5 px-4">
              <button
                onClick={() => {
                  setFullMap(false);
                  setSelectedId(null);
                }}
                aria-label="Close the map"
                className="ar-glass text-ar-text flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              >
                <X size={17} strokeWidth={2.4} />
              </button>
              <span className="ar-glass flex h-9 min-w-0 items-center gap-2 rounded-full pr-3 pl-1">
                <BrandAvatar src={brand.avatarUrl} className="size-7 shrink-0 rounded-full" />
                <span className="text-ar-text truncate text-[13px] font-semibold">
                  {brand.name}
                </span>
                <span className="font-hud text-ar-faint shrink-0 text-[11px]">
                  {layers.loading
                    ? "…"
                    : `${layers.pins.length} ${layers.pins.length === 1 ? "drop" : "drops"}`}
                </span>
              </span>
            </div>
          </div>
          {/* Layers, on the right as on the fan map's rail. */}
          <div
            className="absolute right-4 z-10"
            style={{ top: "calc(var(--ar-top-inset) + 64px)" }}
          >
            <BrandLayerSheetButton layers={layers} />
          </div>
          <PinSheet
            pin={selected}
            fix={fix}
            onClose={() => setSelectedId(null)}
            onCapture={capture}
            onDirections={directions}
          />
        </div>
      )}
    </AppShell>
  );
}
