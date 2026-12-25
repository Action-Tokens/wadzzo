import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { Camera, Check, Footprints, Lock, Navigation, Play, Share2, Trophy, WalletCards } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RewardRow } from "~/components/hunts/HuntCompleteSheet";
import { PaperMap } from "~/components/hunts/PaperMap";
import { PuzzleBoard } from "~/components/hunts/PuzzleBoard";
import { ScreenHeader } from "~/components/shell/ScreenHeader";
import { ArButton } from "~/components/ui/ArButton";
import { Skeleton } from "~/components/ui/Skeleton";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { SERVER_URL } from "~/lib/api/client";
import { distanceMeters, formatDistance } from "~/lib/ar/geo";
import { useGeolocation } from "~/lib/ar/location";
import { useSession } from "~/lib/auth/session";
import { useClaimHuntReward, useFollowHunt, useHunt, useStartHunt } from "~/lib/hunts/api";
import { insideHunt, nextSpot } from "~/lib/hunts/rules";
import type { FanHunt, HuntReward } from "~/lib/hunts/types";
import { useDistanceUnits } from "~/lib/units";
import { useColors } from "~/theme/theme";

/**
 * ── /hunts/[id] ────────────────────────────────────────────────────────────
 *
 * Port of wadzzoAR's /hunts/[id]. A treasure hunt (docs/hunts): its paper map with your progress
 * on it, the puzzle you are filling, and the one thing to do next: start, go to the next spot, or
 * claim the reward. Anyone can look; starting needs a sign-in. Spots are collected in the camera.
 */
export default function HuntScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const hunt = useHunt(id);

  if (hunt.data) return <Hunt hunt={hunt.data} />;
  return (
    <View className="flex-1 bg-ar-bg">
      <ScreenHeader back eyebrow="Treasure hunt" title="" />
      {hunt.isError ? (
        <View className="items-center px-5 py-14">
          <Text className="text-[15px] font-semibold text-ar-text">This hunt isn&rsquo;t here</Text>
          <Text className="mt-1 text-[13px] text-ar-dim">It may have ended.</Text>
          <ArButton className="mt-4" onPress={() => router.replace("/hunts")}>
            See all hunts
          </ArButton>
        </View>
      ) : (
        <View className="items-center px-5">
          <Skeleton style={{ width: "100%", maxWidth: 360, aspectRatio: 1062 / 1800, borderRadius: 16 }} />
        </View>
      )}
    </View>
  );
}

function Hunt({ hunt: h }: { hunt: FanHunt }) {
  useDistanceUnits();
  const { c } = useColors();
  const insets = useSafeAreaInsets();
  const requireAuth = useSession((s) => s.requireAuth);
  const follow = useFollowHunt((s) => s.follow);
  const { fix } = useGeolocation();
  const start = useStartHunt(h.id);
  const claim = useClaimHuntReward(h.id);
  const [error, setError] = useState<string | null>(null);
  const joined = Boolean(h.run);

  // The hunt opened last is the one the camera view shows.
  useEffect(() => {
    if (joined) follow(h.id);
  }, [joined, h.id, follow]);

  const { done, total, complete } = h.progress;
  const next = nextSpot(h, fix);
  const reward = h.reward;
  const here = fix ? insideHunt(h, fix) : false;
  const nextPin = next?.pinId && !next.unavailable ? next.pinId : null;
  const directions = nextPin ? () => router.push({ pathname: "/directions/[id]", params: { id: nextPin, mode: "walk" } }) : null;
  const camera = () => router.push(nextPin ? { pathname: "/ar", params: { target: nextPin } } : "/ar");
  const onError = (e: Error) => setError(e.message);

  let actions: ReactNode = null;
  if (complete) {
    actions =
      reward?.claimed && reward.pinId ? (
        <ArButton block size="lg" variant="primary" icon={WalletCards} onPress={() => router.push(`/collection/${reward.pinId}`)}>
          See it in my collection
        </ArButton>
      ) : reward && !reward.claimed && reward.remaining > 0 && !h.ended ? (
        <ArButton
          block
          size="lg"
          variant="primary"
          icon={Trophy}
          busy={claim.isPending}
          onPress={() => {
            setError(null);
            claim.mutate(undefined, { onError });
          }}
        >
          Claim your reward
        </ArButton>
      ) : (
        <View className="flex-row items-center justify-center gap-2 py-2">
          <Check size={16} strokeWidth={3} color={c("ar-green-hot")} />
          <Text className="text-[14px] font-semibold text-ar-green-hot">You finished this hunt</Text>
        </View>
      );
  } else if (!h.ended) {
    actions = joined ? (
      <View className="flex-row gap-2">
        <View className="flex-1">
          <ArButton block size="lg" variant={here ? "primary" : "outline"} icon={Camera} onPress={camera}>
            Open camera
          </ArButton>
        </View>
        {directions && (
          <View className="flex-1">
            <ArButton block size="lg" variant={here ? "outline" : "primary"} icon={Navigation} onPress={directions}>
              Directions
            </ArButton>
          </View>
        )}
      </View>
    ) : (
      <View className="flex-row gap-2">
        <View className="flex-1">
          <ArButton
            block
            size="lg"
            variant="primary"
            icon={Play}
            busy={start.isPending}
            onPress={() => {
              setError(null);
              const go = () => start.mutate(undefined, { onError });
              if (requireAuth("hunt", go)) go();
            }}
          >
            Start hunt
          </ArButton>
        </View>
        {directions && (
          <View className="flex-1">
            <ArButton block size="lg" variant="outline" icon={Navigation} onPress={directions}>
              Directions
            </ArButton>
          </View>
        )}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-ar-bg">
      <ScreenHeader
        back
        eyebrow={h.brand.name}
        title={h.title}
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share this hunt"
            onPress={() => void Share.share({ message: `${h.title}: ${SERVER_URL}/hunts/${h.id}` })}
          >
            <Glass style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" }}>
              <Share2 size={15} color={c("ar-text")} />
            </Glass>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 20 }}>
        {h.ended && !complete && (
          <View className="rounded-ar border border-ar-line bg-ar-surface px-4 py-3">
            <Text className="text-[13px] text-ar-text">This hunt has ended. You keep the pieces you found.</Text>
          </View>
        )}

        {h.mapImage && (
          <View style={{ width: "100%", maxWidth: 360, alignSelf: "center", borderRadius: 16, overflow: "hidden" }}>
            <PaperMap hunt={h} />
          </View>
        )}

        <Text className="font-hud text-center text-[12px] font-semibold text-ar-dim" style={{ fontVariant: ["tabular-nums"] }}>
          {`${total} spots · ${formatDistance(h.distanceMetres)} · about ${h.estMinutes} min walk`}
        </Text>
        {h.description ? <Text className="text-[13.5px] leading-5 text-ar-dim">{h.description}</Text> : null}

        <View>
          <SectionTitle trailing={`${done} of ${total}`}>Your puzzle</SectionTitle>
          <PuzzleBoard
            cover={h.coverImage}
            found={h.spots.map((s) => s.done)}
            current={joined && !h.ended && next ? next.position - 1 : null}
            numbers
          />
          {!joined && !h.ended && <Text className="mt-2 text-[12.5px] text-ar-dim">Every spot you find gives you one piece of this picture.</Text>}
        </View>

        {reward && <RewardRow thumbnail={reward.thumbnail} name={reward.name} note={rewardNote(reward)} />}

        <View>
          <SectionTitle icon={<Footprints size={12} color={c("ar-text")} />}>Spots</SectionTitle>
          <View className="gap-2">
            {h.spots.map((s) => {
              const isNext = s === next && !h.ended;
              return (
                <View
                  key={s.position}
                  className="flex-row items-center gap-3 rounded-ar border p-2"
                  style={{ borderColor: isNext ? c("ar-green", 0.5) : c("ar-text", 0.05), backgroundColor: isNext ? c("ar-green", 0.1) : c("ar-text", 0.02) }}
                >
                  <View
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 15,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: s.done ? "#1f8a3b" : isNext ? "#fff4d6" : c("ar-text", 0.15),
                    }}
                  >
                    {s.done ? (
                      <Check size={14} strokeWidth={3} color="#fff" />
                    ) : (
                      <Text className="font-hud text-[12px] font-bold" style={{ color: isNext ? "#4a2b12" : c("ar-text") }}>
                        {s.position}
                      </Text>
                    )}
                  </View>
                  {s.imageUrl ? (
                    <Image source={{ uri: s.imageUrl }} style={{ width: 44, height: 44, borderRadius: 22 }} contentFit="cover" />
                  ) : null}
                  <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-[13.5px] font-semibold text-ar-text">
                      {s.title}
                    </Text>
                    {s.done ? (
                      <Text className="text-[12px] text-ar-green-hot">Found</Text>
                    ) : s.unavailable ? (
                      <Text className="text-[12px] text-ar-dim">No longer available</Text>
                    ) : isNext || !s.lockReason ? (
                      // Any order: every spot not found is open, so its clue shows.
                      <Text className="text-[12px] leading-4 text-ar-dim">{s.clue}</Text>
                    ) : (
                      <View className="flex-row items-center gap-1">
                        <Lock size={10} color={c("ar-text-dim")} />
                        <Text numberOfLines={1} className="text-[12px] text-ar-dim">
                          {s.lockReason}
                        </Text>
                      </View>
                    )}
                  </View>
                  {fix && !s.done && (
                    <Text className="font-hud text-[10.5px] font-semibold text-ar-faint" style={{ fontVariant: ["tabular-nums"] }}>
                      {formatDistance(distanceMeters(fix, s))}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {actions && (
        <View className="border-t border-ar-line bg-ar-surface px-5 pt-3" style={{ paddingBottom: Math.max(14, insets.bottom) }}>
          {error && <Text className="mb-2 text-[12.5px] text-ar-danger">{error}</Text>}
          {actions}
          {!complete && <Text className="mt-2 text-center text-[11.5px] text-ar-dim">Look up as you walk, and only go where it is open and safe.</Text>}
        </View>
      )}
    </View>
  );
}

function rewardNote(r: HuntReward) {
  return r.claimed
    ? "You won this. It's yours to keep."
    : r.remaining > 0
      ? `Finish the puzzle to win it. ${r.remaining} of ${r.limit} left.`
      : "All of these rewards are gone. You can still finish the puzzle.";
}

function SectionTitle({ children, icon, trailing }: { children: string; icon?: ReactNode; trailing?: string }) {
  return (
    <View className="mb-2 flex-row items-center gap-1.5">
      {icon}
      <Text className="font-hud text-[13px] font-semibold text-ar-text">{children}</Text>
      {trailing && (
        <Text className="font-hud ml-auto text-[13px] font-semibold text-ar-faint" style={{ fontVariant: ["tabular-nums"] }}>
          {trailing}
        </Text>
      )}
    </View>
  );
}
