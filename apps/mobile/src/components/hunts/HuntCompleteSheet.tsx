import { Image } from "expo-image";
import { router } from "expo-router";
import { Gift, Trophy, WalletCards } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";

import { ArButton } from "~/components/ui/ArButton";
import { BottomSheet } from "~/components/ui/BottomSheet";
import { Bevel } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { formatDistance } from "~/lib/ar/geo";
import { useClaimHuntReward } from "~/lib/hunts/api";
import type { FanHunt } from "~/lib/hunts/types";
import { useColors } from "~/theme/theme";

import { PuzzleBoard } from "./PuzzleBoard";

/**
 * Port of the web's HuntCompleteSheet. Finish (docs/hunts): the last piece is in. The whole
 * picture, what you did, and the reward with Claim right here; once claimed, a way to it in the
 * collection (the app has no wallet-claim flow; the web's "Send it to my wallet" signs with one).
 * Shown once per hunt; then the hunt page keeps the same actions.
 */
export function HuntCompleteSheet({ hunt: t, open, onClose }: { hunt: FanHunt; open: boolean; onClose: () => void }) {
  const claim = useClaimHuntReward(t.id);
  const [error, setError] = useState<string | null>(null);
  const reward = t.reward;
  const canClaim = Boolean(reward && !reward.claimed && reward.remaining > 0);

  return (
    <BottomSheet open={open} onClose={onClose}>
      <View className="items-center px-5 pb-2 pt-2">
        <Animated.View entering={ZoomIn.springify().stiffness(260).damping(18).delay(100)} style={{ width: "100%", maxWidth: 300 }}>
          <PuzzleBoard cover={t.coverImage} found={t.spots.map(() => true)} />
        </Animated.View>
        <Text className="font-hud mt-3 text-[10px] font-semibold uppercase tracking-[2.8px] text-ar-green">Hunt complete</Text>
        <Text className="font-hud mt-1 text-center text-[20px] font-bold text-ar-text">{t.title}</Text>
        <Text className="mt-1 text-[12.5px] text-ar-dim">{`${t.progress.total} spots · ${formatDistance(t.distanceMetres)} · ${t.brand.name}`}</Text>

        {reward && (
          <View className="mt-4 w-full">
            <RewardRow
              thumbnail={reward.thumbnail}
              eyebrow="Your reward"
              name={reward.name}
              note={reward.claimed ? "It's yours" : reward.remaining > 0 ? `${reward.remaining} left` : "All claimed, sorry"}
            />
          </View>
        )}

        {error && <Text className="mt-3 text-[12px] text-ar-danger">{error}</Text>}

        <View className="mt-4 w-full gap-2">
          {canClaim ? (
            <ArButton
              block
              size="lg"
              variant="primary"
              icon={Trophy}
              busy={claim.isPending}
              onPress={() => {
                setError(null);
                claim.mutate(undefined, { onError: (e) => setError(e.message) });
              }}
            >
              Claim reward
            </ArButton>
          ) : reward?.claimed && reward.pinId ? (
            <ArButton
              block
              size="lg"
              variant="primary"
              icon={WalletCards}
              onPress={() => {
                onClose();
                router.push(`/collection/${reward.pinId}`);
              }}
            >
              See it in my collection
            </ArButton>
          ) : null}
          <ArButton block variant="ghost" onPress={onClose}>
            {canClaim ? "Later" : "Done"}
          </ArButton>
        </View>
      </View>
    </BottomSheet>
  );
}

/** A reward's picture (or a gift), its name and one line about it. */
export function RewardRow({ thumbnail, eyebrow, name, note }: { thumbnail: string | null; eyebrow?: string; name: string; note: string }) {
  const { c } = useColors();
  const [broken, setBroken] = useState(false);
  return (
    <Bevel style={{ borderRadius: 16, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View
        style={{ width: 48, height: 48, borderRadius: 12, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: c("ar-green", 0.1) }}
      >
        {thumbnail && !broken ? (
          <Image source={{ uri: thumbnail }} style={{ width: "100%", height: "100%" }} contentFit="cover" onError={() => setBroken(true)} />
        ) : (
          <Gift size={22} color={c("ar-green-hot")} />
        )}
      </View>
      <View className="min-w-0 flex-1">
        {eyebrow && <Text className="font-hud text-[9.5px] font-semibold uppercase tracking-[2px] text-ar-faint">{eyebrow}</Text>}
        <Text numberOfLines={1} className="text-[14px] font-semibold text-ar-text">
          {name}
        </Text>
        <Text className="text-[12px] text-ar-dim">{note}</Text>
      </View>
    </Bevel>
  );
}
