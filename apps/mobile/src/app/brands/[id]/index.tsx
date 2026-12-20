import { router, useLocalSearchParams } from "expo-router";
import { BadgeCheck, Maximize2, Share2 } from "lucide-react-native";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, Share, View, type ListRenderItem } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandAvatar } from "~/components/brand/BrandAvatar";
import { BrandMapHero, BrandMapHeroSkeleton } from "~/components/brand/BrandMap";
import { HoloCard } from "~/components/cards/HoloCard";
import { BackButton } from "~/components/shell/ScreenHeader";
import { ArButton, ArLinkButton } from "~/components/ui/ArButton";
import { SegmentedTabs } from "~/components/ui/SegmentedTabs";
import { CardSkeleton, Skeleton, SkeletonText } from "~/components/ui/Skeleton";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { useToggleFollow } from "~/lib/api/follow";
import { useBrandPinsQuery, useBrandQuery } from "~/lib/api/queries";
import { useSession } from "~/lib/auth/session";
import { useBrandLayerViews } from "~/lib/ar/brandLayers";
import { useBrandMap, WORLD_VIEW } from "~/lib/ar/brandMap";
import type { ArPin } from "~/lib/ar/types";
import { useColors } from "~/theme/theme";

const compact = (n: number) => (n >= 1_000 ? `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));
const PAGE_SIZE = 24;

/** Port of wadzzoAR's /brands/[id]: live drops vs your cards, separately. */
export default function BrandScreen() {
  const { c } = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: brand, isLoading } = useBrandQuery(id ?? null);
  // Opening the page starts on regular drops (docs/layers, brand pages).
  useEffect(() => {
    if (id) useBrandLayerViews.getState().reset(id);
  }, [id]);
  // The hero: this brand's live drops on its base look.
  const brandMap = useBrandMap(brand?.id ?? null);
  const heroHeight = 350 + insets.top;
  // The full-screen brand map (on a drop tapped on the hero).
  // Stable (like the rest of the hero's props), so a tab switch doesn't redraw the map.
  const brandIdOf = brand?.id;
  const openMap = useCallback(
    (pin?: string) => {
      if (brandIdOf) router.push({ pathname: "/brands/[id]/map", params: { id: brandIdOf, ...(pin ? { pin } : {}) } });
    },
    [brandIdOf],
  );
  const topBar = useMemo(() => (brand ? <HeroTopBar brand={brand} onExpand={openMap} /> : null), [brand, openMap]);
  const follow = useToggleFollow();
  const requireAuth = useSession((s) => s.requireAuth);
  const signedIn = useSession((s) => Boolean(s.user));
  const [tab, setTab] = useState<"live" | "yours">("live");
  // The stats count every drop; the list shows the layers on in the map's Layers sheet.
  const show = brandMap.layers.show;
  const liveAll = useBrandPinsQuery({ brandId: id ?? null, tab: "live", pageSize: PAGE_SIZE });
  const yoursAll = useBrandPinsQuery({ brandId: signedIn ? (id ?? null) : null, tab: "yours", pageSize: PAGE_SIZE });
  const liveShown = useBrandPinsQuery({ brandId: show !== undefined ? (id ?? null) : null, tab: "live", pageSize: PAGE_SIZE, show });
  const yoursShown = useBrandPinsQuery({ brandId: show !== undefined && signedIn ? (id ?? null) : null, tab: "yours", pageSize: PAGE_SIZE, show });
  const live = show !== undefined ? liveShown : liveAll;
  const yours = show !== undefined ? yoursShown : yoursAll;
  // The tab pill moves at once; the card grid (heavy foil cards) follows in a deferred render,
  // so switching tabs doesn't wait for the new cards to mount.
  const shownTab = useDeferredValue(tab);
  const active = shownTab === "live" ? live : yours;
  const remaining = active.total - active.pins.length;

  // Stable, so a tab or count change doesn't re-render the cards already on screen.
  const renderCard = useCallback<ListRenderItem<ArPin>>(
    ({ item }) => (
      <View style={{ flex: 1, maxWidth: "50%" }}>
        <HoloCard pin={item} oneFace onPress={() => router.push(`/collection/${item.id}`)} />
      </View>
    ),
    [],
  );

  if (isLoading) {
    // The page's shape while the brand loads: hero, identity row, stats, bio, tabs, two card rows.
    return (
      <View className="flex-1 bg-ar-bg" accessibilityLabel="Loading brand">
        <BrandMapHeroSkeleton height={heroHeight} topInset={insets.top} topBar={<HeroTopBarSkeleton />} />
        <View className="flex-row items-end gap-3 px-5" style={{ marginTop: -30 }}>
          <Skeleton className="h-[60px] w-[60px] rounded-[17px]" />
          <View className="flex-1 pb-1">
            <Skeleton className="h-[18px] w-2/3 rounded-full" />
            <Skeleton className="mt-2 h-2.5 w-1/3 rounded-full" />
          </View>
          <Skeleton className="mb-1 h-9 w-[88px] rounded-[11px]" />
        </View>
        <View className="mt-4 flex-row gap-3 px-5">
          <Skeleton className="h-3 w-[86px] rounded-full" />
          <Skeleton className="h-3 w-14 rounded-full" />
          <Skeleton className="h-3 w-[72px] rounded-full" />
        </View>
        <View className="px-5">
          <SkeletonText lines={2} className="mt-3" />
        </View>
        <Skeleton className="mx-5 mt-5 h-11 rounded-[16px]" />
        <View className="mt-4 flex-row flex-wrap gap-3.5 px-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <View key={i} style={{ width: "47.5%" }}>
              <CardSkeleton />
            </View>
          ))}
        </View>
      </View>
    );
  }
  if (!brand) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-ar-bg px-8">
        <Text className="font-hud text-[15px] font-bold uppercase tracking-[1.8px] text-ar-dim">Brand not found</Text>
        <ArLinkButton href="/brands" variant="primary">
          All brands
        </ArLinkButton>
      </View>
    );
  }

  const header = (
    <View>
      <BrandMapHero
        brandMap={brandMap}
        fallback={WORLD_VIEW}
        height={heroHeight}
        topInset={insets.top}
        onExpand={openMap}
        topBar={topBar}
      />

      {/* One identity row: the avatar on the map's lower edge, name beside it, Follow at the end. */}
      <View className="flex-row items-end gap-3 px-5" style={{ marginTop: -30 }}>
        <Animated.View entering={ZoomIn.springify().stiffness(320).damping(24)}>
          <BrandAvatar src={brand.avatarUrl} style={{ width: 60, height: 60, borderRadius: 17, borderWidth: 3, borderColor: c("ar-bg") }} />
        </Animated.View>
        <View className="flex-1 pb-1">
          <View className="flex-row items-center gap-1">
            <Text numberOfLines={1} className="shrink text-[18px] font-semibold text-ar-text">
              {brand.name}
            </Text>
            {brand.verified && <BadgeCheck size={15} strokeWidth={2.4} color={c("ar-green-hot")} accessibilityLabel="Verified" />}
          </View>
          <Text numberOfLines={1} className="font-hud text-[10.5px] uppercase tracking-[1.4px] text-ar-faint">
            @{brand.handle}
            {brand.region ? ` · ${brand.region}` : ""}
          </Text>
        </View>
        <View className="pb-1">
          <ArButton
            size="sm"
            variant={brand.followed ? "outline" : "primary"}
            busy={follow.pendingId === brand.id}
            onPress={() => {
              const go = () => follow.toggle(brand);
              if (!requireAuth("follow", go)) return;
              go();
            }}
          >
            {follow.labelFor(brand)}
          </ArButton>
        </View>
      </View>

      {/* Stats on one line; the live count in the accent. */}
      <View className="mt-3.5 flex-row flex-wrap items-baseline px-5" accessibilityRole="summary">
        <Stat value={compact(brand.followers)} label={brand.followers === 1 ? "follower" : "followers"} />
        <Dot />
        <Stat value={String(liveAll.total)} label="live" accent />
        {signedIn && (
          <>
            <Dot />
            <Stat value={String(yoursAll.total)} label="you hold" />
          </>
        )}
      </View>

      <About tagline={brand.tagline} bio={brand.bio} />

      {follow.error && (
        <View className="mx-5 mt-3 rounded-ar border border-ar-danger/40 bg-ar-danger/10 px-3.5 py-2.5">
          <Text className="text-[12px] leading-5 text-ar-danger">{follow.error}</Text>
        </View>
      )}
      {brand.followed && <Text className="mt-2 px-5 text-[11px] leading-5 text-ar-faint">Their private and members-only drops now show on your map.</Text>}

      <SegmentedTabs
        className="mx-5 mt-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "live", label: "Live drops", count: live.total },
          { id: "yours", label: "Your collectibles", count: yours.total },
        ]}
      />
      <View style={{ height: 16 }} />
    </View>
  );

  return (
    <FlatList
      className="flex-1 bg-ar-bg"
      data={active.isLoading ? [] : active.pins}
      keyExtractor={(p) => p.id}
      numColumns={2}
      ListHeaderComponent={header}
      columnWrapperStyle={{ gap: 14, paddingHorizontal: 20 }}
      contentContainerStyle={{ gap: 14, paddingBottom: insets.bottom + 32 }}
      renderItem={renderCard}
      // As on Collection: each card stacks blend-mode foil layers, so mount a few at a time and
      // keep ~3 screens of them instead of the default ~21.
      // The foil cards are heavy: a tab switch mounts two rows first, then two at a time.
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={7}
      removeClippedSubviews
      ListEmptyComponent={
        active.isLoading ? (
          <View className="flex-row flex-wrap gap-3.5 px-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <View key={i} style={{ width: "47.5%" }}>
                <CardSkeleton />
              </View>
            ))}
          </View>
        ) : (
          <View className="items-center py-12">
            <Text className="font-hud text-[13px] font-bold uppercase tracking-[1.8px] text-ar-dim">{show !== undefined ? "Nothing in the layers shown" : shownTab === "live" ? "Nothing live right now" : "None yet"}</Text>
            <Text className="mt-1.5 max-w-[17rem] text-center text-[12.5px] leading-5 text-ar-faint">
              {show !== undefined
                ? "Turn on more layers in the map's Layers button to see their drops."
                : shownTab === "live" ? `Follow ${brand.name} and you'll see their next drop the moment it lands.` : `Capture one of ${brand.name}'s pins and it'll show up here.`}
            </Text>
          </View>
        )
      }
      ListFooterComponent={
        remaining > 0 ? (
          <View className="mt-3 items-center">
            <ArButton busy={active.isFetchingNextPage} onPress={() => void active.fetchNextPage()}>
              {`Show ${Math.min(remaining, PAGE_SIZE)} more · ${remaining} left`}
            </ArButton>
          </View>
        ) : null
      }
    />
  );
}

function Stat({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  const { c } = useColors();
  return (
    <Text className="text-[12.5px] text-ar-dim">
      <Text className="font-semibold" style={{ color: accent ? c("ar-green-hot") : c("ar-text") }}>
        {value}
      </Text>{" "}
      {label}
    </Text>
  );
}

function Dot() {
  return <Text className="px-1.5 text-[12.5px] text-ar-faint">·</Text>;
}

/** The tagline, two lines; "more" opens the full bio under it (the old About section). */
function About({ tagline, bio }: { tagline: string | null | undefined; bio: string | null | undefined }) {
  const [open, setOpen] = useState(false);
  const lead = tagline || bio;
  if (!lead) return null;
  const rest = tagline && bio && bio !== tagline ? bio : null;
  const long = Boolean(rest) || lead.length > 90;
  return (
    <Pressable
      className="mt-2 px-5"
      disabled={!long}
      onPress={() => setOpen((o) => !o)}
      accessibilityRole={long ? "button" : undefined}
      accessibilityLabel={long ? (open ? "Show less about this brand" : "Show more about this brand") : undefined}
    >
      <Text numberOfLines={open ? undefined : 2} className="text-[13px] leading-5 text-ar-dim">
        {open && rest ? `${lead}\n\n${rest}` : lead}
      </Text>
      {long && <Text className="mt-0.5 text-[12px] font-semibold text-ar-green-hot">{open ? "less" : "more"}</Text>}
    </Pressable>
  );
}

/** Back, expand and share over the map. */
const HeroTopBar = memo(function HeroTopBar({ brand, onExpand }: { brand: { name: string; tagline: string | null; bio: string }; onExpand: () => void }) {
  const { c } = useColors();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <BackButton fallback="/brands" />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable onPress={() => onExpand()} accessibilityRole="button" accessibilityLabel="Open the map full screen">
          <Glass style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" }}>
            <Maximize2 size={15} strokeWidth={2.2} color={c("ar-text")} />
          </Glass>
        </Pressable>
        <Pressable onPress={() => void Share.share({ title: brand.name, message: brand.tagline ?? brand.bio })} accessibilityLabel="Share this brand">
          <Glass style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" }}>
            <Share2 size={15} strokeWidth={2.2} color={c("ar-text")} />
          </Glass>
        </Pressable>
      </View>
    </View>
  );
});

/** The top bar while loading: a working back button; expand and share as empty glass. */
function HeroTopBarSkeleton() {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <BackButton fallback="/brands" />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Glass style={{ width: 36, height: 36, borderRadius: 18 }} />
        <Glass style={{ width: 36, height: 36, borderRadius: 18 }} />
      </View>
    </View>
  );
}
